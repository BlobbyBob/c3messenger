import { createC3Authenticator } from "./c3-auth";
import {
  createC3MessageClient,
  type C3Message,
} from "./c3-messages";
import { createC3Transport } from "./c3-transport";
import { deliverQueuedMessages } from "./message-delivery";
import { installMessageSyncHandler } from "./message-sync";
import { createBrowserOutboxStore, type MessageOutbox } from "./outbox-store";
import { createBrowserTokenStore, type TokenStore } from "./token-store";
import {
  createBrowserPushNotificationPreferencesStore,
  type MessageNotificationCursor,
  type PushNotificationPreferencesStore,
} from "./push-notification-preferences";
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
  data?: { conversationUsername: string };
}

export interface ClientFetchedNotificationDependencies {
  tokenStore: Pick<TokenStore, "getToken">;
  preferences: Pick<
    PushNotificationPreferencesStore,
    | "getPreviewsEnabled"
    | "getMessageCursor"
    | "saveMessageCursor"
  >;
  messageClient: Pick<ReturnType<typeof createC3MessageClient>, "listMessages">;
  showNotification: (
    title: string,
    options: GenericNotificationOptions,
  ) => Promise<unknown>;
  timeoutMs?: number;
}

export interface NotificationWindowClient {
  url: string;
  focus(): Promise<unknown>;
  navigate(url: string): Promise<NotificationWindowClient | null>;
}

export interface NotificationClientManager {
  matchAll(options: {
    type: "window";
    includeUncontrolled: true;
  }): Promise<NotificationWindowClient[]>;
  openWindow(url: string): Promise<unknown>;
}

interface NotificationClickEvent extends Event {
  notification: {
    data?: unknown;
    close(): void;
  };
  waitUntil(promise: Promise<unknown>): void;
}

type ClientFetchedNotificationResult =
  | "generic"
  | "none"
  | "previews";

export function installPwaWorkerActivationHandler(
  scope: Pick<EventTarget, "addEventListener">,
  claimClients: () => Promise<unknown>,
): void {
  scope.addEventListener("activate", (event) => {
    if (!isWorkerLifecycleEvent(event)) return;
    event.waitUntil(claimClients());
  });
}

export function installClientFetchedNotificationHandler(
  scope: Pick<EventTarget, "addEventListener">,
  dependencies: ClientFetchedNotificationDependencies,
): void {
  scope.addEventListener("push", (event) => {
    if (
      !isPushNotificationEvent(event) ||
      event.data?.text() !== newMessagesPushPayload
    ) {
      return;
    }

    event.waitUntil(
      handleClientFetchedNotification(dependencies),
    );
  });
}

export function installNotificationClickHandler(
  scope: Pick<EventTarget, "addEventListener">,
  clients: NotificationClientManager,
  serviceWorkerUrl: string,
): void {
  scope.addEventListener("notificationclick", (event) => {
    if (!isNotificationClickEvent(event)) return;
    event.notification.close();
    event.waitUntil(
      openNotificationConversation(
        clients,
        serviceWorkerUrl,
        event.notification.data,
      ),
    );
  });
}

async function handleClientFetchedNotification(
  dependencies: ClientFetchedNotificationDependencies,
): Promise<void> {
  const controller = new AbortController();
  try {
    const timeoutMs = dependencies.timeoutMs ?? 5_000;
    const result = await withTimeout(
      showClientFetchedPreviews(dependencies, controller.signal),
      timeoutMs,
    );
    if (result === "generic") {
      await showGenericNotification(dependencies.showNotification);
    }
  } catch (error) {
    controller.abort();
    console.error("Client-fetched notification previews failed.", error);
    await showGenericNotification(dependencies.showNotification);
  }
}

async function showClientFetchedPreviews(
  dependencies: ClientFetchedNotificationDependencies,
  signal: AbortSignal,
): Promise<ClientFetchedNotificationResult> {
  if (!(await dependencies.preferences.getPreviewsEnabled())) return "generic";
  throwIfAborted(signal);
  const token = await dependencies.tokenStore.getToken();
  if (!token) return "generic";
  throwIfAborted(signal);

  const options = {
    direction: "received",
    read: false,
    pageSize: 100,
    signal,
  } as const;
  const firstPage = await dependencies.messageClient.listMessages(
    token,
    1,
    options,
  );
  const pages = [firstPage];
  const totalPages = Math.ceil(
    firstPage.pagination.total / firstPage.pagination.pageSize,
  );
  for (let page = 2; page <= totalPages; page += 1) {
    throwIfAborted(signal);
    pages.push(
      await dependencies.messageClient.listMessages(token, page, options),
    );
  }
  throwIfAborted(signal);
  const messagesByUsername = new Map<string, C3Message[]>();
  let unreadMessageWithoutSender = false;
  for (const message of pages.flatMap(({ data }) => data)) {
    if (message.read !== false) continue;
    const username = message.sender?.username;
    if (!username) {
      unreadMessageWithoutSender = true;
      continue;
    }
    const messages = messagesByUsername.get(username);
    if (messages) {
      messages.push(message);
    } else {
      messagesByUsername.set(username, [message]);
    }
  }

  const cursors = new Map<string, MessageNotificationCursor | null>(
    await Promise.all(
      [...messagesByUsername.keys()].map(async (username) => [
        username,
        await dependencies.preferences.getMessageCursor(username),
      ] as const),
    ),
  );
  throwIfAborted(signal);
  const previews = [...messagesByUsername].flatMap(([username, messages]) => {
    const cursor = cursors.get(username) ?? null;
    const newMessages = messages.filter((message) =>
      isNewNotificationMessage(message, cursor),
    );
    if (newMessages.length === 0) return [];

    return [
      {
        username,
        messages: newMessages,
        cursor: nextMessageCursor(newMessages, cursor),
      },
    ];
  });
  if (previews.length === 0) {
    return unreadMessageWithoutSender ? "generic" : "none";
  }

  for (const preview of previews) {
    throwIfAborted(signal);
    const latestMessage = latestMessageFirst(preview.messages)[0];
    if (!latestMessage) continue;
    const count = preview.messages.length;
    await dependencies.showNotification(
      `${count} new ${count === 1 ? "message" : "messages"} from ${preview.username}`,
      {
        body: latestMessage.body || latestMessage.subject,
        tag: `new-message-${preview.username}`,
        data: { conversationUsername: preview.username },
      },
    );
    throwIfAborted(signal);
  }

  throwIfAborted(signal);
  await Promise.all(
    previews.map(({ username, cursor }) =>
      dependencies.preferences.saveMessageCursor(username, cursor),
    ),
  );
  return "previews";
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new Error("Fetching notification previews was cancelled.");
  }
}

function isNewNotificationMessage(
  message: C3Message,
  cursor: MessageNotificationCursor | null,
): boolean {
  if (!cursor) return true;
  const timestamp = Date.parse(message.timestamp);
  if (timestamp > cursor.timestamp) return true;
  if (timestamp < cursor.timestamp || message.id === null) return false;
  return !cursor.messageIds.includes(message.id);
}

function nextMessageCursor(
  messages: C3Message[],
  previous: MessageNotificationCursor | null,
): MessageNotificationCursor {
  const latestTimestamp = Math.max(
    ...messages.map((message) => Date.parse(message.timestamp)),
  );
  const previousIds =
    previous?.timestamp === latestTimestamp ? previous.messageIds : [];
  const messageIds = messages
    .filter((message) => Date.parse(message.timestamp) === latestTimestamp)
    .map((message) => message.id)
    .filter((id): id is string => id !== null);
  return {
    timestamp: latestTimestamp,
    messageIds: [...new Set([...previousIds, ...messageIds])],
  };
}

function latestMessageFirst(messages: C3Message[]): C3Message[] {
  return [...messages].sort(
    (left, right) =>
      Date.parse(right.timestamp) - Date.parse(left.timestamp),
  );
}

function showGenericNotification(
  showNotification: ClientFetchedNotificationDependencies["showNotification"],
): Promise<unknown> {
  return showNotification(newMessagesNotificationTitle, {
    body: newMessagesNotificationBody,
    tag: newMessagesNotificationTag,
  });
}

async function withTimeout<T>(
  operation: Promise<T>,
  timeoutMs: number,
): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error("Fetching notification previews timed out.")),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
  }
}

async function openNotificationConversation(
  clients: NotificationClientManager,
  serviceWorkerUrl: string,
  data: unknown,
): Promise<void> {
  const destination = new URL("/", serviceWorkerUrl);
  const username = notificationConversationUsername(data);
  if (username) destination.searchParams.set("conversation", username);

  const windows = await clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  const existingWindow = windows.find(
    (client) => new URL(client.url).origin === destination.origin,
  );
  if (!existingWindow) {
    await clients.openWindow(destination.href);
    return;
  }

  const navigatedWindow = await existingWindow.navigate(destination.href);
  if (navigatedWindow) {
    await navigatedWindow.focus();
    return;
  }
  await clients.openWindow(destination.href);
}

function notificationConversationUsername(data: unknown): string | null {
  if (
    !isRecord(data) ||
    typeof data.conversationUsername !== "string" ||
    data.conversationUsername.trim().length === 0
  ) {
    return null;
  }
  return data.conversationUsername;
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
    clients?: NotificationClientManager & {
      claim: () => Promise<unknown>;
    };
    registration?: {
      showNotification: (
        title: string,
        options: GenericNotificationOptions,
      ) => Promise<unknown>;
    };
    location?: { href: string };
  };
  const skipWaiting = workerScope.skipWaiting;
  const claimClients = workerScope.clients?.claim.bind(workerScope.clients);
  const showNotification =
    workerScope.registration?.showNotification.bind(workerScope.registration);
  const clients = workerScope.clients;
  const serviceWorkerUrl = workerScope.location?.href;
  if (
    typeof skipWaiting !== "function" ||
    !claimClients ||
    !showNotification ||
    !clients ||
    !serviceWorkerUrl
  ) {
    throw new Error("The service worker update API is unavailable.");
  }

  const transport = createC3Transport({
    baseUrl: "https://api.events.ccc.de/",
  });
  const authenticator = createC3Authenticator(transport);
  const messageClient = createC3MessageClient(transport);
  const tokenStore = createBrowserTokenStore();

  installClientFetchedNotificationHandler(globalThis, {
    tokenStore,
    preferences: createBrowserPushNotificationPreferencesStore(),
    messageClient,
    showNotification,
  });
  installNotificationClickHandler(globalThis, clients, serviceWorkerUrl);
  installUpdateMessageHandler(globalThis, () => skipWaiting.call(workerScope));
  installPwaWorkerActivationHandler(globalThis, claimClients);

  installOutboxWorker(globalThis, {
    outbox: createBrowserOutboxStore(),
    tokenStore,
    authenticator,
    messageClient,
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

function isNotificationClickEvent(
  event: Event,
): event is NotificationClickEvent {
  return (
    "notification" in event &&
    isRecord(event.notification) &&
    "close" in event.notification &&
    typeof event.notification.close === "function" &&
    "waitUntil" in event &&
    typeof event.waitUntil === "function"
  );
}
