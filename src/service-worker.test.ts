import { describe, expect, it } from "bun:test";
import { createC3MessageClient } from "./c3/c3-messages";
import { createC3Transport } from "./c3/c3-transport";
import { messageSyncTag } from "./messaging/message-sync";
import { createBrowserOutboxStore } from "./storage/outbox-store";
import { requestUrlFromInput } from "./test-support/test-helpers";
import {
  installClientFetchedNotificationHandler,
  installPwaWorkerActivationHandler,
  installNotificationClickHandler,
  installOutboxWorker,
  installUpdateMessageHandler,
  type NotificationWindowClient,
} from "./service-worker";
import { createBrowserTokenStore } from "./storage/token-store";
import {
  createBrowserPushNotificationPreferencesStore,
} from "./storage/push-notification-preferences";

describe("Message service worker", () => {
  it("claims open pages when a service worker activates", async () => {
    let claimCount = 0;
    const scope = new window.EventTarget();
    installPwaWorkerActivationHandler(scope, async () => {
      claimCount += 1;
    });

    let completion: Promise<void> | undefined;
    const event = new Event("activate");
    Object.defineProperty(event, "waitUntil", {
      value: (promise: Promise<unknown>) => {
        completion = promise.then(() => {});
      },
    });
    scope.dispatchEvent(event);
    await completion;

    expect(claimCount).toBe(1);
  });

  it("activates a waiting worker only for an accepted update message", async () => {
    let skipWaitingCount = 0;
    const scope = new window.EventTarget();
    installUpdateMessageHandler(scope, async () => {
      skipWaitingCount += 1;
    });

    scope.dispatchEvent(new Event("message"));
    expect(skipWaitingCount).toBe(0);

    let completion: Promise<void> | undefined;
    const event = new Event("message");
    Object.defineProperties(event, {
      data: { value: { type: "SKIP_WAITING" } },
      waitUntil: {
        value: (promise: Promise<unknown>) => {
          completion = promise.then(() => {});
        },
      },
    });
    scope.dispatchEvent(event);
    await completion;

    expect(skipWaitingCount).toBe(1);
  });

  it("shows a generic notification only for the relay's new-message marker", async () => {
    const databaseName = `40c3-messenger-generic-worker-test-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    const preferences = createBrowserPushNotificationPreferencesStore({
      databaseName: `${databaseName}-notifications`,
    });
    let messageFetchCount = 0;
    const notifications: Array<{
      title: string;
      options: { body: string; tag: string; data?: unknown };
    }> = [];
    const messageClient = createC3MessageClient(
      createC3Transport({
        baseUrl: "https://api.c3.test/",
        fetchImpl: async () => {
          messageFetchCount += 1;
          return Response.json({
            data: [],
            pagination: { page_size: 100, page: 1, total: 0 },
          });
        },
      }),
    );
    const scope = new window.EventTarget();
    installClientFetchedNotificationHandler(scope, {
      tokenStore,
      preferences,
      messageClient,
      showNotification: async (title, options) => {
        notifications.push({ title, options });
      },
    });

    const unrelated = createPushEvent('{"type":"other"}');
    scope.dispatchEvent(unrelated.event);
    expect(unrelated.completion).toBeUndefined();

    const alert = createPushEvent('{"type":"new-messages"}');
    scope.dispatchEvent(alert.event);
    await alert.completion;

    expect(notifications).toEqual([
      {
        title: "New messages",
        options: {
          body: "You have new messages.",
          tag: "new-messages",
        },
      },
    ]);

    const malformed = createPushEvent("{");
    scope.dispatchEvent(malformed.event);
    expect(malformed.completion).toBeUndefined();
    expect(notifications).toHaveLength(1);
    expect(messageFetchCount).toBe(0);
  });

  it("uses a generic notification when the 40C3 API request fails", async () => {
    const databaseName = `40c3-messenger-preview-failure-test-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    const preferences = createBrowserPushNotificationPreferencesStore({
      databaseName: `${databaseName}-notifications`,
    });
    await preferences.setPreviewsEnabled(true);
    const messageClient = createC3MessageClient(
      createC3Transport({
        baseUrl: "https://api.c3.test/",
        fetchImpl: async () => {
          throw new TypeError("Network unavailable.");
        },
      }),
    );
    const notifications: string[] = [];
    const scope = new window.EventTarget();
    installClientFetchedNotificationHandler(scope, {
      tokenStore,
      preferences,
      messageClient,
      showNotification: async (title) => {
        notifications.push(title);
      },
    });

    const alert = createPushEvent('{"type":"new-messages"}');
    scope.dispatchEvent(alert.event);
    await alert.completion;

    expect(notifications).toEqual(["New messages"]);
  });

  it("shows one latest preview and count per Direct conversation without marking Messages read", async () => {
    const databaseName = `40c3-messenger-preview-worker-test-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    const preferences = createBrowserPushNotificationPreferencesStore({
      databaseName: `${databaseName}-notifications`,
    });
    await preferences.setPreviewsEnabled(true);
    const requestedUrls: URL[] = [];
    const received = [
      createReceivedMessage(
        "message-lin-old",
        "lin",
        "2026-12-22T05:55:00Z",
        "Older",
      ),
      createReceivedMessage(
        "message-eve",
        "eve",
        "2026-12-22T05:59:00Z",
        "Eve's message",
      ),
      createReceivedMessage(
        "message-lin-new",
        "lin",
        "2026-12-22T06:00:00Z",
        "Latest from Lin",
      ),
    ];
    const messageClient = createC3MessageClient(
      createC3Transport({
        baseUrl: "https://api.c3.test/",
        fetchImpl: async (input, init) => {
          const url = requestUrlFromInput(input);
          requestedUrls.push(url);
          expect(new Headers(init?.headers).get("Authorization")).toBe(
            "Bearer participant-token",
          );
          return Response.json({
            data: received,
            pagination: { page_size: 100, page: 1, total: received.length },
          });
        },
      }),
    );
    const notifications: Array<{
      title: string;
      options: { body: string; tag: string; data?: unknown };
    }> = [];
    const scope = new window.EventTarget();
    installClientFetchedNotificationHandler(scope, {
      tokenStore,
      preferences,
      messageClient,
      showNotification: async (title, options) => {
        notifications.push({ title, options });
      },
    });

    const alert = createPushEvent('{"type":"new-messages"}');
    scope.dispatchEvent(alert.event);
    await alert.completion;

    expect(requestedUrls).toHaveLength(1);
    expect(requestedUrls[0]?.searchParams.get("received")).toBe("true");
    expect(requestedUrls[0]?.searchParams.get("read")).toBe("false");
    expect(requestedUrls.some((url) => url.pathname.endsWith("/read/"))).toBe(
      false,
    );
    expect(notifications).toEqual([
      {
        title: "2 new messages from lin",
        options: {
          body: "Latest from Lin",
          tag: "new-message-lin",
          data: { conversationUsername: "lin" },
        },
      },
      {
        title: "1 new message from eve",
        options: {
          body: "Eve's message",
          tag: "new-message-eve",
          data: { conversationUsername: "eve" },
        },
      },
    ]);
  });

  it("counts unread Messages across API pages in a Direct conversation", async () => {
    const databaseName = `40c3-messenger-preview-pagination-test-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    const preferences = createBrowserPushNotificationPreferencesStore({
      databaseName: `${databaseName}-notifications`,
    });
    await preferences.setPreviewsEnabled(true);
    const messages = Array.from({ length: 101 }, (_, index) =>
      createReceivedMessage(
        `message-${index}`,
        "lin",
        new Date(Date.parse("2026-12-22T06:00:00Z") - index * 1_000).toISOString(),
        index === 0 ? "Latest message" : `Message ${index}`,
      ),
    );
    const requestedPages: string[] = [];
    const messageClient = createC3MessageClient(
      createC3Transport({
        baseUrl: "https://api.c3.test/",
        fetchImpl: async (input) => {
          const url = requestUrlFromInput(input);
          const page = Number(url.searchParams.get("page") ?? "1");
          requestedPages.push(String(page));
          const start = (page - 1) * 100;
          return Response.json({
            data: messages.slice(start, start + 100),
            pagination: { page_size: 100, page, total: messages.length },
          });
        },
      }),
    );
    const notifications: string[] = [];
    const scope = new window.EventTarget();
    installClientFetchedNotificationHandler(scope, {
      tokenStore,
      preferences,
      messageClient,
      showNotification: async (title) => {
        notifications.push(title);
      },
    });

    const alert = createPushEvent('{"type":"new-messages"}');
    scope.dispatchEvent(alert.event);
    await alert.completion;

    expect(requestedPages).toEqual(["1", "2"]);
    expect(notifications).toEqual(["101 new messages from lin"]);
  });

  it("does not repeat a preview for an unread Message already notified", async () => {
    const databaseName = `40c3-messenger-preview-cursor-test-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    const preferences = createBrowserPushNotificationPreferencesStore({
      databaseName: `${databaseName}-notifications`,
    });
    await preferences.setPreviewsEnabled(true);
    const message = createReceivedMessage(
      "message-already-notified",
      "lin",
      "2026-12-22T06:00:00Z",
      "Unread until the conversation is opened",
    );
    const messageClient = createC3MessageClient(
      createC3Transport({
        baseUrl: "https://api.c3.test/",
        fetchImpl: async () =>
          Response.json({
            data: [message],
            pagination: { page_size: 100, page: 1, total: 1 },
          }),
      }),
    );
    const notifications: string[] = [];
    const scope = new window.EventTarget();
    installClientFetchedNotificationHandler(scope, {
      tokenStore,
      preferences,
      messageClient,
      showNotification: async (title) => {
        notifications.push(title);
      },
    });

    const firstAlert = createPushEvent('{"type":"new-messages"}');
    scope.dispatchEvent(firstAlert.event);
    await firstAlert.completion;
    const duplicateAlert = createPushEvent('{"type":"new-messages"}');
    scope.dispatchEvent(duplicateAlert.event);
    await duplicateAlert.completion;

    expect(notifications).toEqual(["1 new message from lin"]);
  });

  it("uses a generic notification when an unread Message has no sender", async () => {
    const databaseName = `40c3-messenger-preview-unknown-sender-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    const preferences = createBrowserPushNotificationPreferencesStore({
      databaseName: `${databaseName}-notifications`,
    });
    await preferences.setPreviewsEnabled(true);
    const messageClient = createC3MessageClient(
      createC3Transport({
        baseUrl: "https://api.c3.test/",
        fetchImpl: async () =>
          Response.json({
            data: [
              {
                ...createReceivedMessage(
                  "message-without-sender",
                  "unused",
                  "2026-12-22T06:00:00Z",
                  "Unavailable sender",
                ),
                sender: null,
              },
            ],
            pagination: { page_size: 100, page: 1, total: 1 },
          }),
      }),
    );
    const notifications: string[] = [];
    const scope = new window.EventTarget();
    installClientFetchedNotificationHandler(scope, {
      tokenStore,
      preferences,
      messageClient,
      showNotification: async (title) => {
        notifications.push(title);
      },
    });

    const alert = createPushEvent('{"type":"new-messages"}');
    scope.dispatchEvent(alert.event);
    await alert.completion;

    expect(notifications).toEqual(["New messages"]);
  });

  it("falls back to a generic notification and ignores a late preview response", async () => {
    const databaseName = `40c3-messenger-preview-timeout-test-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    const preferences = createBrowserPushNotificationPreferencesStore({
      databaseName: `${databaseName}-notifications`,
    });
    await preferences.setPreviewsEnabled(true);
    let requestSignal: AbortSignal | null | undefined;
    let resolveFetch: ((response: Response) => void) | undefined;
    const messageClient = createC3MessageClient(
      createC3Transport({
        baseUrl: "https://api.c3.test/",
        fetchImpl: async (_input, init) => {
          requestSignal = init?.signal;
          return new Promise<Response>((resolve) => {
            resolveFetch = resolve;
          });
        },
      }),
    );
    const notifications: string[] = [];
    const scope = new window.EventTarget();
    installClientFetchedNotificationHandler(scope, {
      tokenStore,
      preferences,
      messageClient,
      timeoutMs: 50,
      showNotification: async (title) => {
        notifications.push(title);
      },
    });

    const alert = createPushEvent('{"type":"new-messages"}');
    scope.dispatchEvent(alert.event);
    await alert.completion;

    expect(notifications).toEqual(["New messages"]);
    expect(requestSignal?.aborted).toBe(true);

    resolveFetch?.(
      Response.json({
        data: [
          createReceivedMessage(
            "message-late",
            "lin",
            "2026-12-22T06:00:00Z",
            "Arrived too late",
          ),
        ],
        pagination: { page_size: 100, page: 1, total: 1 },
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(notifications).toEqual(["New messages"]);
  });

  it("navigates an existing app window to the notified Direct conversation", async () => {
    let navigatedUrl: string | undefined;
    let focusCount = 0;
    let closeCount = 0;
    let windowClient: NotificationWindowClient;
    windowClient = {
      url: "https://messenger.test/",
      focus: async () => {
        focusCount += 1;
      },
      navigate: async (url) => {
        navigatedUrl = url;
        return windowClient;
      },
    };
    const scope = new window.EventTarget();
    installNotificationClickHandler(
      scope,
      {
        matchAll: async () => [windowClient],
        openWindow: async () => {
          throw new Error("An existing app window should be reused.");
        },
      },
      "https://messenger.test/service-worker.js",
    );

    const click = createNotificationClickEvent({
      conversationUsername: "lin",
    }, () => {
      closeCount += 1;
    });
    scope.dispatchEvent(click.event);
    await click.completion;

    expect(closeCount).toBe(1);
    expect(new URL(navigatedUrl ?? "https://messenger.test/").pathname).toBe(
      "/",
    );
    expect(
      new URL(navigatedUrl ?? "https://messenger.test/").searchParams.get(
        "conversation",
      ),
    ).toBe("lin");
    expect(focusCount).toBe(1);
  });

  it("opens the app at the notified conversation when no window is open", async () => {
    let openedUrl: string | undefined;
    const scope = new window.EventTarget();
    installNotificationClickHandler(
      scope,
      {
        matchAll: async () => [],
        openWindow: async (url) => {
          openedUrl = url;
        },
      },
      "https://messenger.test/service-worker.js",
    );

    const click = createNotificationClickEvent(
      { conversationUsername: "lin" },
      () => {},
    );
    scope.dispatchEvent(click.event);
    await click.completion;

    expect(
      new URL(openedUrl ?? "https://messenger.test/").searchParams.get(
        "conversation",
      ),
    ).toBe("lin");
  });

  it("sends a queued Message when the browser dispatches its Background Sync event", async () => {
    const outbox = createBrowserOutboxStore({
      databaseName: `40c3-messenger-worker-test-${crypto.randomUUID()}`,
    });
    await outbox.enqueue({
      id: "worker-message",
      senderUsername: "ada",
      recipientUsername: "lin",
      body: "Hello from Background Sync",
      createdAt: "2026-12-21T15:00:00.000Z",
      status: "queued",
      nextAttemptAt: null,
      attemptId: null,
      error: null,
    });
    let sendCount = 0;
    const messageClient = createC3MessageClient(
      createC3Transport({
        baseUrl: "https://api.c3.test/",
        fetchImpl: async () => {
          sendCount += 1;
          return Response.json(
            {
              data: {
                id: "accepted-message",
                timestamp: "2026-12-21T15:01:00Z",
                subject: "Hello from Background Sync",
                body: "Hello from Background Sync",
                sender: { username: "ada" },
                recipient: { username: "lin" },
              },
            },
            { status: 201 },
          );
        },
      }),
    );
    const scope = new window.EventTarget();
    installOutboxWorker(scope, {
      outbox,
      tokenStore: { getToken: async () => "participant-token" },
      authenticator: {
        authenticate: async () => ({
          username: "ada",
          canReadMessages: true,
          canSend: true,
        }),
      },
      messageClient,
    });

    let completion: Promise<void> | undefined;
    const event = new Event("sync");
    Object.defineProperties(event, {
      tag: { value: messageSyncTag },
      waitUntil: {
        value: (promise: Promise<unknown>) => {
          completion = promise.then(() => {});
        },
      },
    });
    scope.dispatchEvent(event);
    await completion;

    expect(sendCount).toBe(1);
    await expect(outbox.list()).resolves.toEqual([
      expect.objectContaining({ status: "accepted" }),
    ]);
  });

  it("signals Background Sync to retry after a rate-limited send", async () => {
    const outbox = createBrowserOutboxStore({
      databaseName: `40c3-messenger-worker-rate-limit-test-${crypto.randomUUID()}`,
    });
    await outbox.enqueue({
      id: "rate-limited-message",
      senderUsername: "ada",
      recipientUsername: "lin",
      body: "Wait before retrying",
      createdAt: "2026-12-21T15:00:00.000Z",
      status: "queued",
      nextAttemptAt: null,
      attemptId: null,
      error: null,
    });
    let sendCount = 0;
    const messageClient = createC3MessageClient(
      createC3Transport({
        baseUrl: "https://api.c3.test/",
        fetchImpl: async () => {
          sendCount += 1;
          return new Response(null, {
            status: 429,
            headers: { "Retry-After": "30" },
          });
        },
      }),
    );
    const scope = new window.EventTarget();
    installOutboxWorker(scope, {
      outbox,
      tokenStore: { getToken: async () => "participant-token" },
      authenticator: {
        authenticate: async () => ({
          username: "ada",
          canReadMessages: true,
          canSend: true,
        }),
      },
      messageClient,
    });

    let completion: Promise<void> | undefined;
    const event = new Event("sync");
    Object.defineProperties(event, {
      tag: { value: messageSyncTag },
      waitUntil: {
        value: (promise: Promise<unknown>) => {
          completion = promise.then(() => {});
        },
      },
    });
    scope.dispatchEvent(event);
    expect(completion).toBeDefined();
    if (!completion) return;
    await expect(completion).rejects.toThrow(
      "A queued Message is waiting for Retry-After.",
    );

    expect(sendCount).toBe(1);
    await expect(outbox.list()).resolves.toEqual([
      expect.objectContaining({
        status: "rate-limited",
        nextAttemptAt: expect.any(Number),
      }),
    ]);
  });
});

function createPushEvent(payload: string): {
  event: Event;
  completion: Promise<void> | undefined;
} {
  let completion: Promise<void> | undefined;
  const event = new Event("push");
  Object.defineProperties(event, {
    data: { value: { text: () => payload } },
    waitUntil: {
      value: (promise: Promise<unknown>) => {
        completion = promise.then(() => {});
      },
    },
  });
  return { event, get completion() { return completion; } };
}

function createNotificationClickEvent(
  data: unknown,
  close: () => void,
): { event: Event; completion: Promise<void> | undefined } {
  let completion: Promise<void> | undefined;
  const event = new Event("notificationclick");
  Object.defineProperties(event, {
    notification: { value: { data, close } },
    waitUntil: {
      value: (promise: Promise<unknown>) => {
        completion = promise.then(() => {});
      },
    },
  });
  return { event, get completion() { return completion; } };
}

function createReceivedMessage(
  id: string,
  senderUsername: string,
  timestamp: string,
  body: string,
) {
  return {
    id,
    timestamp,
    subject: body,
    body,
    sender: { username: senderUsername },
    recipient: { username: "participant" },
    read: false,
  };
}
