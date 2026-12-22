import { describe, expect, it } from "bun:test";
import { createC3MessageClient } from "../c3/c3-messages";
import { createC3Transport } from "../c3/c3-transport";
import { deliverQueuedMessages } from "./message-delivery";
import { createBrowserOutboxStore } from "../storage/outbox-store";

describe("queued Message delivery", () => {
  it("does not retry a rate-limited Message before Retry-After", async () => {
    const databaseName = `40c3-messenger-delivery-test-${crypto.randomUUID()}`;
    const outbox = createBrowserOutboxStore({ databaseName });
    await outbox.enqueue(queuedMessage());
    let now = 1_000;
    let sendCount = 0;
    const client = createC3MessageClient(
      createC3Transport({
        baseUrl: "https://api.c3.test/",
        fetchImpl: async () => {
          sendCount += 1;
          return sendCount === 1
            ? new Response(null, {
                status: 429,
                headers: { "Retry-After": "30" },
              })
            : acceptedMessageResponse();
        },
      }),
    );

    const firstAttempt = await deliverQueuedMessages({
      outbox,
      messageClient: client,
      token: "participant-token",
      username: "ada",
      now: () => now,
    });

    expect(firstAttempt[0]?.status).toBe("rate-limited");
    await expect(outbox.list()).resolves.toEqual([
      expect.objectContaining({
        status: "rate-limited",
        nextAttemptAt: 31_000,
      }),
    ]);

    now = 30_999;
    await expect(
      deliverQueuedMessages({
        outbox,
        messageClient: client,
        token: "participant-token",
        username: "ada",
        now: () => now,
      }),
    ).resolves.toEqual([]);
    expect(sendCount).toBe(1);

    now = 31_000;
    const retry = await deliverQueuedMessages({
      outbox,
      messageClient: client,
      token: "participant-token",
      username: "ada",
      now: () => now,
    });

    expect(retry[0]?.status).toBe("accepted");
    expect(sendCount).toBe(2);
    await expect(outbox.list()).resolves.toEqual([
      expect.objectContaining({ status: "accepted" }),
    ]);
  });

  it("keeps a network-failed Message uncertain and never retries it automatically", async () => {
    const outbox = createBrowserOutboxStore({
      databaseName: `40c3-messenger-delivery-test-${crypto.randomUUID()}`,
    });
    await outbox.enqueue(queuedMessage());
    let sendCount = 0;
    const client = createC3MessageClient(
      createC3Transport({
        baseUrl: "https://api.c3.test/",
        fetchImpl: async () => {
          sendCount += 1;
          if (sendCount === 1) throw new TypeError("Network unavailable.");
          return acceptedMessageResponse();
        },
      }),
    );

    const firstAttempt = await deliverQueuedMessages({
      outbox,
      messageClient: client,
      token: "participant-token",
      username: "ada",
    });

    expect(firstAttempt[0]?.status).toBe("uncertain");
    await expect(outbox.list()).resolves.toEqual([
      expect.objectContaining({ status: "uncertain" }),
    ]);
    await expect(
      deliverQueuedMessages({
        outbox,
        messageClient: client,
        token: "participant-token",
        username: "ada",
      }),
    ).resolves.toEqual([]);
    expect(sendCount).toBe(1);
  });

  it("does not send a queued Message as a different participant", async () => {
    const outbox = createBrowserOutboxStore({
      databaseName: `40c3-messenger-delivery-test-${crypto.randomUUID()}`,
    });
    await outbox.enqueue(queuedMessage());
    let sendCount = 0;
    const messageClient = createC3MessageClient(
      createC3Transport({
        baseUrl: "https://api.c3.test/",
        fetchImpl: async () => {
          sendCount += 1;
          return acceptedMessageResponse();
        },
      }),
    );

    await expect(
      deliverQueuedMessages({
        outbox,
        messageClient,
        token: "different-participant-token",
        username: "bob",
      }),
    ).resolves.toEqual([]);
    expect(sendCount).toBe(0);
    await expect(outbox.list()).resolves.toEqual([
      expect.objectContaining({ status: "queued" }),
    ]);
  });
});

function queuedMessage() {
  return {
    id: crypto.randomUUID(),
    senderUsername: "ada",
    recipientUsername: "lin",
    body: "Hello Lin",
    createdAt: "2026-12-21T15:00:00.000Z",
    status: "queued" as const,
    nextAttemptAt: null,
    attemptId: null,
    error: null,
  };
}

function acceptedMessageResponse(): Response {
  return Response.json(
    {
      data: {
        id: "accepted-message",
        timestamp: "2026-12-21T15:01:00Z",
        subject: "Hello Lin",
        body: "Hello Lin",
        sender: { username: "ada" },
        recipient: { username: "lin" },
      },
    },
    { status: 201 },
  );
}
