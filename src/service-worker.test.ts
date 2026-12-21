import { describe, expect, it } from "bun:test";
import { createC3MessageClient } from "./c3-messages";
import { createC3Transport } from "./c3-transport";
import { messageSyncTag } from "./message-sync";
import { createBrowserOutboxStore } from "./outbox-store";
import {
  installPwaWorkerActivationHandler,
  installGenericPushNotificationHandler,
  installOutboxWorker,
  installUpdateMessageHandler,
} from "./service-worker";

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
    const notifications: Array<{
      title: string;
      options: { body: string; tag: string };
    }> = [];
    const scope = new window.EventTarget();
    installGenericPushNotificationHandler(scope, async (title, options) => {
      notifications.push({ title, options });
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
