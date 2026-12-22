import type { C3AuthResult, C3Authenticator } from "../c3/c3-auth";
import type { C3MessageClient } from "../c3/c3-messages";
import { deliverQueuedMessages } from "../messaging/message-delivery";
import { registerBackgroundMessageSync } from "../messaging/message-sync";
import type { MessageDraft } from "../storage/draft-store";
import type {
  CachedMessage,
  MessageCache,
  MessageStore,
} from "../storage/message-store";
import type {
  MessageOutbox,
  OutboxMessage,
} from "../storage/outbox-store";
import type { TokenStore } from "../storage/token-store";
import {
  errorMessage,
  mergeCachedMessages,
} from "./messenger-model";

export interface OutboxState {
  activeToken: string | null;
  authenticator: C3Authenticator | undefined;
  messageClient: C3MessageClient | undefined;
  messageStore: MessageStore | undefined;
  outboxStore: MessageOutbox | undefined;
  tokenStore: TokenStore | undefined;
  authResult: C3AuthResult | null;
  messageCache: MessageCache;
  outboxMessages: OutboxMessage[];
  isClearingData: boolean;
  isSending: boolean;
  authNeedsRefresh: boolean;
  sendStatus: string;
}

export interface OutboxPort {
  getState(): OutboxState;
  updateState(update: Partial<OutboxState>): void;
  clearSavedDraft(): Promise<void>;
  useAuthenticatedAccount(username: string | null): Promise<void>;
}

export class OutboxController {
  private isFlushing = false;
  private retryTimer: number | null = null;

  constructor(private readonly port: OutboxPort) {}

  get isFlushingOutbox(): boolean {
    return this.isFlushing;
  }

  dispose(): void {
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  async send(recipient: string, body: string): Promise<void> {
    let state = this.port.getState();
    if (state.isClearingData) return;
    recipient = recipient.trim();
    if (!recipient) {
      this.port.updateState({ sendStatus: "Enter a recipient username." });
      return;
    }
    if (!body.trim()) {
      this.port.updateState({ sendStatus: "Enter a Message." });
      return;
    }
    if (!state.activeToken || !state.messageClient) {
      this.port.updateState({
        sendStatus: "Message sending is not configured.",
      });
      return;
    }
    if (!state.outboxStore) {
      this.port.updateState({
        sendStatus: "Message queue storage is not configured.",
      });
      return;
    }
    if (!state.authResult?.canSend) {
      this.port.updateState({ sendStatus: "Sending is currently unavailable." });
      return;
    }
    if (state.isSending) {
      this.port.updateState({
        sendStatus: "Wait for the Message send to finish before sending another.",
      });
      return;
    }

    const outbox = state.outboxStore;
    const messageClient = state.messageClient;
    const token = state.activeToken;
    const username = state.authResult.username;
    this.port.updateState({ isSending: true });
    let messagePersisted = false;
    try {
      const queuedMessage: OutboxMessage = {
        id: crypto.randomUUID(),
        senderUsername: username,
        recipientUsername: recipient,
        body,
        createdAt: new Date().toISOString(),
        status: "queued",
        nextAttemptAt: null,
        attemptId: null,
        error: null,
      };
      this.port.updateState({ sendStatus: "Queueing Message…" });
      await outbox.enqueue(queuedMessage);
      messagePersisted = true;
      await this.port.clearSavedDraft();
      this.port.updateState({ outboxMessages: await outbox.list() });

      if (!window.navigator.onLine) {
        this.port.updateState({
          sendStatus: `Message queued for ${recipient}; it will be sent when you are online.`,
        });
        await this.registerMessageSync();
        this.scheduleRetry();
        return;
      }

      this.port.updateState({ sendStatus: "Sending Message…" });
      const results = await deliverQueuedMessages({
        outbox,
        messageClient,
        token,
        username,
      });
      const result = results.find(({ id }) => id === queuedMessage.id);
      const reconciliationError = await this.refreshFromStore();

      if (result?.status === "accepted") {
        if (!reconciliationError) {
          this.port.updateState({
            sendStatus: `Message sent to ${recipient}.`,
          });
        }
      } else if (result?.status === "failed") {
        const authResult = this.port.getState().authResult;
        this.port.updateState({
          sendStatus: result.error ?? "The Message could not be sent.",
          ...(result.httpStatus === 503 && authResult
            ? { authResult: { ...authResult, canSend: false } }
            : {}),
        });
      } else if (result?.status === "uncertain") {
        this.port.updateState({
          sendStatus: result.error ?? "Delivery status is uncertain.",
        });
      } else if (result?.status === "rate-limited") {
        this.port.updateState({
          sendStatus: result.error ?? "The Message was rate-limited.",
        });
      } else {
        this.port.updateState({ sendStatus: `Message queued for ${recipient}.` });
      }

      await this.registerMessageSync();
      this.scheduleRetry();
    } catch (error) {
      this.port.updateState({
        sendStatus: messagePersisted
          ? `Message is stored locally, but delivery status could not be confirmed: ${errorMessage(error)}`
          : `Message could not be queued: ${errorMessage(error)}`,
      });
      if (messagePersisted) {
        try {
          const outbox = this.port.getState().outboxStore;
          if (outbox) {
            this.port.updateState({
              outboxMessages: await outbox.recoverInterrupted(),
            });
          }
        } catch (recoveryError) {
          const sendStatus = this.port.getState().sendStatus;
          this.port.updateState({
            sendStatus: `${sendStatus} Outbox status could not be refreshed: ${errorMessage(recoveryError)}`,
          });
        }
      }
    } finally {
      this.port.updateState({ isSending: false });
    }
  }

  async resume(): Promise<void> {
    let state = this.port.getState();
    if (
      !state.outboxStore ||
      !window.navigator.onLine ||
      state.isClearingData ||
      state.isSending ||
      this.isFlushing
    ) {
      return;
    }

    this.isFlushing = true;
    try {
      state = this.port.getState();
      if (!state.activeToken && state.tokenStore) {
        this.port.updateState({
          activeToken: await state.tokenStore.getToken(),
        });
      }
      state = this.port.getState();
      if (!state.activeToken) return;

      if ((!state.authResult || state.authNeedsRefresh) && state.authenticator) {
        const token = state.activeToken;
        const refreshedAuth = await state.authenticator.authenticate(token);
        await state.tokenStore?.saveAuthResult(token, refreshedAuth);
        this.port.updateState({
          authResult: refreshedAuth,
          authNeedsRefresh: false,
        });
        await this.port.useAuthenticatedAccount(refreshedAuth.username);
      }

      await this.refreshFromStore();
      state = this.port.getState();
      if (
        !state.authResult?.canSend ||
        !state.messageClient ||
        !state.activeToken
      ) {
        return;
      }

      const now = Date.now();
      const outbox = state.outboxStore;
      if (!outbox) return;
      const pending = await outbox.list();
      const hasEligibleMessage = pending.some(
        (message) =>
          message.senderUsername === state.authResult?.username &&
          (message.status === "queued" ||
            (message.status === "rate-limited" &&
              message.nextAttemptAt !== null &&
              message.nextAttemptAt <= now)),
      );
      if (!hasEligibleMessage) return;

      this.port.updateState({ isSending: true });
      const { messageClient, activeToken, authResult } = state;
      const results = await deliverQueuedMessages({
        outbox,
        messageClient,
        token: activeToken,
        username: authResult.username,
      });
      const reconciliationError = await this.refreshFromStore();

      for (const result of results) {
        if (result.status === "accepted") {
          const message = pending.find(({ id }) => id === result.id);
          if (message && !reconciliationError) {
            this.port.updateState({
              sendStatus: `Message sent to ${message.recipientUsername}.`,
            });
          }
        } else if (result.error) {
          const currentAuthResult = this.port.getState().authResult;
          this.port.updateState({
            sendStatus: result.error,
            ...(result.status === "failed" &&
            result.httpStatus === 503 &&
            currentAuthResult
              ? { authResult: { ...currentAuthResult, canSend: false } }
              : {}),
          });
        }
      }

      await this.registerMessageSync();
    } catch (error) {
      this.port.updateState({
        sendStatus: `Queued Messages could not be sent: ${errorMessage(error)}`,
      });
    } finally {
      this.port.updateState({ isSending: false });
      this.isFlushing = false;
      this.scheduleRetry();
    }
  }

  async refreshFromStore(): Promise<string | null> {
    let state = this.port.getState();
    if (!state.outboxStore) return null;

    const outbox = state.outboxStore;
    const username = state.authResult?.username ?? state.messageCache.username;
    const messages = await outbox.list();
    let reconciliationError: string | null = null;
    for (const queued of messages) {
      if (queued.senderUsername !== username) continue;

      if (queued.status === "accepted" && queued.acceptedMessage) {
        const accepted: CachedMessage = {
          ...queued.acceptedMessage,
          direction: "sent",
        };
        state = this.port.getState();
        const mergedMessages = mergeCachedMessages(
          state.messageCache.messages,
          [accepted],
        );
        const addedCount =
          mergedMessages.length - state.messageCache.messages.length;
        const messageCache = {
          ...state.messageCache,
          messages: mergedMessages,
          page: Math.max(state.messageCache.page, 1),
          total: state.messageCache.total + addedCount,
        };
        this.port.updateState({ messageCache });
        if (state.messageStore) {
          try {
            await state.messageStore.save(messageCache);
          } catch (error) {
            reconciliationError = `Message sent to ${queued.recipientUsername}, but the conversation could not be saved for offline use: ${errorMessage(error)}`;
            this.port.updateState({ sendStatus: reconciliationError });
            continue;
          }
        }
        await outbox.remove(queued.id);
      } else if (queued.status === "failed") {
        this.port.updateState({
          sendStatus: queued.error ?? "The Message could not be sent.",
        });
      }
    }

    state = this.port.getState();
    this.port.updateState({ outboxMessages: await outbox.list() });
    return reconciliationError;
  }

  private async registerMessageSync(): Promise<void> {
    if (
      !this.port.getState().outboxMessages.some(
        (message) =>
          message.status === "queued" || message.status === "rate-limited",
      )
    ) {
      return;
    }

    try {
      const registered = await registerBackgroundMessageSync();
      if (!registered && !this.port.getState().sendStatus) {
        this.port.updateState({
          sendStatus:
            "Queued Message saved locally; it will send when you return online.",
        });
      }
    } catch (error) {
      this.port.updateState({
        sendStatus: `Message remains queued; Background Sync could not be registered: ${errorMessage(error)}. It will send when you return online.`,
      });
    }
  }

  private scheduleRetry(): void {
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }

    const nextRetry = this.port
      .getState()
      .outboxMessages.filter(
        (message) =>
          message.status === "rate-limited" &&
          message.nextAttemptAt !== null,
      )
      .reduce<number | null>(
        (earliest, message) => {
          if (message.nextAttemptAt === null) return earliest;
          return earliest === null
            ? message.nextAttemptAt
            : Math.min(earliest, message.nextAttemptAt);
        },
        null,
      );
    if (nextRetry === null) return;

    const delay = Math.max(1_000, nextRetry - Date.now());
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      void this.resume();
    }, delay);
  }
}
