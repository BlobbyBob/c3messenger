import { C3ApiError, type C3AuthResult } from "../c3/c3-auth";
import type { C3MessageClient } from "../c3/c3-messages";
import type {
  CachedMessage,
  MessageCache,
  MessageStore,
} from "../storage/message-store";
import {
  errorMessage,
  getConversations,
  mergeCachedMessages,
  type MessageLoadResult,
} from "./messenger-model";

export interface MessageHistoryState {
  activeToken: string | null;
  authResult: C3AuthResult | null;
  messageClient: C3MessageClient | undefined;
  messageStore: MessageStore | undefined;
  messageCache: MessageCache;
  messagesStatus: string;
  isLoadingMessages: boolean;
  isSynchronizingMessages: boolean;
  canRetryMessages: boolean;
  activeConversationKey: string | null;
  isClearingData: boolean;
  readStatus: string;
  isMarkingMessagesRead: boolean;
}

export interface MessageHistoryPort {
  getState(): MessageHistoryState;
  updateState(update: Partial<MessageHistoryState>): void;
}

export class MessageHistoryController {
  private historySyncGeneration = 0;

  constructor(private readonly port: MessageHistoryPort) {}

  get hasMoreMessages(): boolean {
    const { messageCache } = this.port.getState();
    return (
      messageCache.page > 0 &&
      messageCache.page * messageCache.pageSize < messageCache.total
    );
  }

  cancel(): void {
    this.historySyncGeneration += 1;
    this.port.updateState({
      isSynchronizingMessages: false,
      isLoadingMessages: false,
    });
  }

  async loadRecent(): Promise<void> {
    if (!this.port.getState().authResult?.canReadMessages) {
      this.port.updateState({
        messagesStatus:
          "Message access is unavailable. Use a token with message access.",
      });
      return;
    }
    if (await this.loadMessages(1)) {
      void this.synchronize();
    }
  }

  async synchronize(): Promise<void> {
    const state = this.port.getState();
    if (
      state.isSynchronizingMessages ||
      !this.hasMoreMessages ||
      !state.activeToken ||
      !state.messageClient
    ) {
      return;
    }

    const generation = this.historySyncGeneration;
    this.port.updateState({ isSynchronizingMessages: true });
    try {
      while (
        this.hasMoreMessages &&
        generation === this.historySyncGeneration
      ) {
        const page = this.port.getState().messageCache.page + 1;
        const loaded = await this.loadMessages(page, true, generation);
        if (!loaded) return;
      }
    } finally {
      if (generation === this.historySyncGeneration) {
        this.port.updateState({ isSynchronizingMessages: false });
      }
    }
  }

  async markConversationMessagesRead(key: string): Promise<void> {
    let state = this.port.getState();
    if (state.isClearingData || state.isMarkingMessagesRead) return;

    const conversation = getConversations(
      state.messageCache,
      state.authResult?.username ?? null,
    ).find((entry) => entry.key === key);
    if (!conversation) return;

    const messageIds = [
      ...new Set(
        conversation.messages
          .filter(
            (message) =>
              message.direction === "received" &&
              message.id !== null &&
              message.read !== true,
          )
          .map((message) => message.id)
          .filter((id): id is string => id !== null),
      ),
    ];
    if (messageIds.length === 0) return;
    if (!state.activeToken || !state.messageClient) {
      this.port.updateState({
        readStatus: "Connect to mark received Messages as read.",
      });
      return;
    }

    this.port.updateState({
      isMarkingMessagesRead: true,
      readStatus: "Marking received Messages as read…",
    });
    try {
      state = this.port.getState();
      const updatedCount = await state.messageClient!.markMessagesRead(
        state.activeToken!,
        messageIds,
      );
      if (updatedCount === messageIds.length) {
        const updatedIds = new Set(messageIds);
        state = this.port.getState();
        this.port.updateState({
          messageCache: {
            ...state.messageCache,
            messages: state.messageCache.messages.map((message) =>
              message.id !== null && updatedIds.has(message.id)
                ? { ...message, read: true }
                : message,
            ),
          },
        });
      } else {
        try {
          await this.refreshReadStatuses(messageIds);
        } catch (error) {
          this.port.updateState({
            readStatus: `${updatedCount} of ${messageIds.length} Messages marked as read, but unread status could not be refreshed: ${errorMessage(error)}`,
          });
          return;
        }
      }

      state = this.port.getState();
      if (state.messageStore) {
        try {
          await state.messageStore.save(state.messageCache);
        } catch (error) {
          this.port.updateState({
            readStatus: `Messages marked as read, but the update could not be saved for offline use: ${errorMessage(error)}`,
          });
          return;
        }
      }

      this.port.updateState({
        readStatus:
          updatedCount === messageIds.length
            ? `${updatedCount} Message${updatedCount === 1 ? "" : "s"} marked as read.`
            : `${updatedCount} of ${messageIds.length} Messages marked as read.`,
      });
    } catch (error) {
      this.port.updateState({ readStatus: errorMessage(error) });
    } finally {
      this.port.updateState({ isMarkingMessagesRead: false });
    }
  }

  private async refreshReadStatuses(messageIds: string[]): Promise<void> {
    const state = this.port.getState();
    if (!state.activeToken || !state.messageClient) {
      throw new Error("Message read status refresh is not configured.");
    }

    const requestedIds = new Set(messageIds);
    const readStatuses = new Map<string, boolean | null | undefined>();
    const username = state.authResult?.username ?? state.messageCache.username;
    const lastPage = Math.max(state.messageCache.page, 1);
    for (let page = 1; page <= lastPage; page += 1) {
      const messages = username
        ? (await state.messageClient.listMessages(state.activeToken, page)).data
        : (await this.listMessagesWithoutUsername(page)).data;
      for (const message of messages) {
        if (message.id !== null && requestedIds.has(message.id)) {
          readStatuses.set(message.id, message.read);
        }
      }
    }

    const current = this.port.getState();
    this.port.updateState({
      messageCache: {
        ...current.messageCache,
        messages: current.messageCache.messages.map((message) =>
          message.id !== null && readStatuses.has(message.id)
            ? { ...message, read: readStatuses.get(message.id) }
            : message,
        ),
      },
    });
  }

  private async loadMessages(
    page: number,
    backgroundSync = false,
    generation = this.historySyncGeneration,
  ): Promise<boolean> {
    let state = this.port.getState();
    if (!state.activeToken || !state.messageClient) {
      this.port.updateState({
        messagesStatus: "Message loading is not configured.",
      });
      return false;
    }
    if (state.isLoadingMessages) return false;

    const token = state.activeToken;
    this.port.updateState({
      isLoadingMessages: true,
      canRetryMessages: false,
      messagesStatus: backgroundSync
        ? this.historySyncProgress()
        : page === 1
          ? "Loading recent Messages…"
          : "Loading older Messages…",
    });

    try {
      state = this.port.getState();
      const username = state.authResult?.username ?? state.messageCache.username;
      const result = username
        ? await state.messageClient!.listMessages(token, page)
        : await this.listMessagesWithoutUsername(page);
      state = this.port.getState();
      if (
        generation !== this.historySyncGeneration ||
        token !== state.activeToken
      ) {
        return false;
      }

      const restartHistory =
        page === 1 &&
        state.messageCache.page > 1 &&
        (state.messageCache.total !== result.pagination.total ||
          state.messageCache.pageSize !== result.pagination.pageSize);
      const messageCache: MessageCache = {
        ...state.messageCache,
        messages: mergeCachedMessages(
          state.messageCache.messages,
          result.data,
        ),
        username:
          state.authResult?.username ?? state.messageCache.username,
        page: restartHistory
          ? 1
          : Math.max(state.messageCache.page, result.pagination.page),
        pageSize: result.pagination.pageSize,
        total: result.pagination.total,
      };
      this.port.updateState({ messageCache });

      if (state.messageStore) {
        try {
          await state.messageStore.save(messageCache);
        } catch (error) {
          this.port.updateState({
            messagesStatus: backgroundSync
              ? `History sync incomplete. Messages could not be saved for offline use: ${errorMessage(error)}`
              : `Messages loaded, but could not be saved for offline use: ${errorMessage(error)}`,
            canRetryMessages: true,
          });
          return false;
        }
      }

      const current = this.port.getState();
      this.port.updateState({
        messagesStatus: this.hasMoreMessages
          ? this.historySyncProgress()
          : current.messageCache.messages.length > 0
            ? `${current.messageCache.messages.length} Messages synchronized.`
            : "No recent Messages.",
      });

      if (current.activeConversationKey) {
        await this.markConversationMessagesRead(current.activeConversationKey);
      }
      return true;
    } catch (error) {
      state = this.port.getState();
      if (
        generation !== this.historySyncGeneration ||
        token !== state.activeToken
      ) {
        return false;
      }
      this.port.updateState({
        messagesStatus: backgroundSync
          ? `History sync incomplete. ${errorMessage(error)} Older Messages will resume when you return or retry.`
          : error instanceof C3ApiError && error.status === 403
            ? error.message
            : `Messages could not be loaded: ${errorMessage(error)}${state.messageCache.messages.length > 0 ? " Showing saved Messages." : ""}`,
        canRetryMessages: true,
      });
      return false;
    } finally {
      if (generation === this.historySyncGeneration) {
        this.port.updateState({ isLoadingMessages: false });
      }
    }
  }

  private historySyncProgress(): string {
    const { messageCache } = this.port.getState();
    const totalPages = Math.ceil(
      messageCache.total / messageCache.pageSize,
    );
    return `Synchronizing message history: page ${messageCache.page} of ${totalPages}…`;
  }

  private async listMessagesWithoutUsername(
    page: number,
  ): Promise<MessageLoadResult> {
    const state = this.port.getState();
    if (!state.activeToken || !state.messageClient) {
      throw new Error("Message loading is not configured.");
    }

    const [sent, received] = await Promise.all([
      state.messageClient.listMessages(state.activeToken, page, {
        direction: "sent",
      }),
      state.messageClient.listMessages(state.activeToken, page, {
        direction: "received",
      }),
    ]);

    return {
      data: [
        ...sent.data.map((message) => ({
          ...message,
          direction: "sent" as const,
        })),
        ...received.data.map((message) => ({
          ...message,
          direction: "received" as const,
        })),
      ],
      pagination: {
        page,
        pageSize: Math.min(
          sent.pagination.pageSize,
          received.pagination.pageSize,
        ),
        total: Math.max(sent.pagination.total, received.pagination.total),
      },
    };
  }
}
