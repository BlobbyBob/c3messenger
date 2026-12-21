import { describe, expect, it } from "bun:test";
import { createC3MessageClient } from "./c3-messages";
import { createC3Transport } from "./c3-transport";
import { messageSyncTag } from "./message-sync";
import { createBrowserOutboxStore } from "./outbox-store";
import {
  installPwaWorkerActivationHandler,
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
