import { createC3Authenticator } from "./c3-auth";
import { createC3MessageClient } from "./c3-messages";
import { createC3Transport } from "./c3-transport";
import { deliverQueuedMessages } from "./message-delivery";
import { installMessageSyncHandler } from "./message-sync";
import { createBrowserOutboxStore, type MessageOutbox } from "./outbox-store";
import { createBrowserTokenStore, type TokenStore } from "./token-store";
import { isRecord } from "./guards";
import {
  newMessagesNotificationBody,
  newMessagesNotificationTag,
  newMessagesNotificationTitle,
  newMessagesPushPayload,
} from "./push-notification";

export interface OutboxWorkerDependencies {
  outbox: MessageOutbox;
  tokenStore: Pick<TokenStore, "getToken">;
  authenticator: Pick<ReturnType<typeof createC3Authenticator>, "authenticate">;
  messageClient: ReturnType<typeof createC3MessageClient>;
}

interface UpdateMessageEvent extends Event {
  data: unknown;
  waitUntil(promise: Promise<unknown>): void;
}

interface WorkerLifecycleEvent extends Event {
  waitUntil(promise: Promise<unknown>): void;
}

interface PushNotificationEvent extends Event {
  data: { text(): string } | null;
  waitUntil(promise: Promise<unknown>): void;
}

export interface GenericNotificationOptions {
  body: string;
  tag: string;
}

export function installPwaWorkerActivationHandler(
  scope: Pick<EventTarget, "addEventListener">,
  claimClients: () => Promise<unknown>,
): void {
  scope.addEventListener("activate", (event) => {
    if (!isWorkerLifecycleEvent(event)) return;
    event.waitUntil(claimClients());
  });
}

export function installGenericPushNotificationHandler(
  scope: Pick<EventTarget, "addEventListener">,
  showNotification: (
    title: string,
    options: GenericNotificationOptions,
  ) => Promise<unknown>,
): void {
  scope.addEventListener("push", (event) => {
    if (
      !isPushNotificationEvent(event) ||
      event.data?.text() !== newMessagesPushPayload
    ) {
      return;
    }

    event.waitUntil(
      showNotification(newMessagesNotificationTitle, {
        body: newMessagesNotificationBody,
        tag: newMessagesNotificationTag,
      }),
    );
  });
}

export function installUpdateMessageHandler(
  scope: Pick<EventTarget, "addEventListener">,
  skipWaiting: () => Promise<unknown>,
): void {
  scope.addEventListener("message", (event) => {
    if (!isUpdateMessageEvent(event)) return;
    event.waitUntil(skipWaiting());
  });
}

export function installOutboxWorker(
  scope: Pick<EventTarget, "addEventListener">,
  dependencies: OutboxWorkerDependencies,
): void {
  installMessageSyncHandler(scope, async () => {
    await dependencies.outbox.recoverInterrupted();
    const token = await dependencies.tokenStore.getToken();
    if (!token) return;

    const authResult = await dependencies.authenticator.authenticate(token);
    if (!authResult.canSend) return;

    await deliverQueuedMessages({
      outbox: dependencies.outbox,
      messageClient: dependencies.messageClient,
      token,
      username: authResult.username,
    });
    const pending = await dependencies.outbox.list();
    if (
      pending.some(
        (message) =>
          message.senderUsername === authResult.username &&
          message.status === "rate-limited" &&
          message.nextAttemptAt !== null &&
          message.nextAttemptAt > Date.now(),
      )
    ) {
      throw new Error("A queued Message is waiting for Retry-After.");
    }
  });
}

if (typeof window === "undefined") {
  const workerScope = globalThis as typeof globalThis & {
    skipWaiting?: () => Promise<void>;
    clients?: { claim: () => Promise<unknown> };
    registration?: {
      showNotification: (
        title: string,
        options: GenericNotificationOptions,
      ) => Promise<unknown>;
    };
  };
  const skipWaiting = workerScope.skipWaiting;
  const claimClients = workerScope.clients?.claim.bind(workerScope.clients);
  const showNotification =
    workerScope.registration?.showNotification.bind(workerScope.registration);
  if (typeof skipWaiting !== "function" || !claimClients || !showNotification) {
    throw new Error("The service worker update API is unavailable.");
  }
  installGenericPushNotificationHandler(globalThis, showNotification);
  installUpdateMessageHandler(globalThis, () => skipWaiting.call(workerScope));
  installPwaWorkerActivationHandler(globalThis, claimClients);

  const transport = createC3Transport({
    baseUrl: "https://api.events.ccc.de/",
  });
  installOutboxWorker(globalThis, {
    outbox: createBrowserOutboxStore(),
    tokenStore: createBrowserTokenStore(),
    authenticator: createC3Authenticator(transport),
    messageClient: createC3MessageClient(transport),
  });
}

function isUpdateMessageEvent(event: Event): event is UpdateMessageEvent {
  return (
    "data" in event &&
    isRecord(event.data) &&
    event.data.type === "SKIP_WAITING" &&
    "waitUntil" in event &&
    typeof event.waitUntil === "function"
  );
}

function isWorkerLifecycleEvent(event: Event): event is WorkerLifecycleEvent {
  return "waitUntil" in event && typeof event.waitUntil === "function";
}

function isPushNotificationEvent(event: Event): event is PushNotificationEvent {
  return (
    "data" in event &&
    "waitUntil" in event &&
    typeof event.waitUntil === "function" &&
    (event.data === null ||
      (isRecord(event.data) && typeof event.data.text === "function"))
  );
}
