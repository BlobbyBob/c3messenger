import { describe, expect, it } from "bun:test";
import { createBrowserOutboxStore } from "./outbox-store";

describe("browser message outbox", () => {
  it("restores queued Messages and lets only one store claim them", async () => {
    const databaseName = `40c3-messenger-outbox-test-${crypto.randomUUID()}`;
    const store = createBrowserOutboxStore({ databaseName });
    const queuedMessage = {
      id: "queued-message",
      senderUsername: "ada",
      recipientUsername: "lin",
      body: "Hello Lin",
      createdAt: "2026-12-21T15:00:00.000Z",
      status: "queued" as const,
      nextAttemptAt: null,
      attemptId: null,
      error: null,
    };

    await store.enqueue(queuedMessage);

    const afterReload = createBrowserOutboxStore({ databaseName });
    await expect(afterReload.list()).resolves.toEqual([queuedMessage]);
    const workerStore = createBrowserOutboxStore({ databaseName });
    const claims = await Promise.all([
      afterReload.claim(
        queuedMessage.id,
        Date.parse(queuedMessage.createdAt),
        "attempt-1",
      ),
      workerStore.claim(
        queuedMessage.id,
        Date.parse(queuedMessage.createdAt),
        "attempt-2",
      ),
    ]);

    expect(claims.filter(Boolean)).toHaveLength(1);
    await expect(
      afterReload.claim(
        queuedMessage.id,
        Date.parse(queuedMessage.createdAt),
        "attempt-3",
      ),
    ).resolves.toBeNull();
  });

  it("recovers an interrupted send as uncertain instead of retrying it", async () => {
    const databaseName = `40c3-messenger-outbox-test-${crypto.randomUUID()}`;
    const store = createBrowserOutboxStore({ databaseName });
    const queuedMessage = {
    id: "interrupted-message",
    senderUsername: "ada",
    recipientUsername: "lin",
    body: "Hello Lin",
    createdAt: "2026-12-21T15:00:00.000Z",
    status: "queued" as const,
    nextAttemptAt: null,
    attemptId: null,
    error: null,
    };
    await store.enqueue(queuedMessage);
    await store.claim(queuedMessage.id, Date.now(), "interrupted-attempt");

    const afterReload = createBrowserOutboxStore({ databaseName });
    const recovered = await afterReload.recoverInterrupted();

    expect(recovered).toEqual([
    expect.objectContaining({
      id: queuedMessage.id,
      status: "uncertain",
      error:
        "Delivery status is uncertain. Check your Messages before trying again.",
    }),
    ]);
    await expect(
    afterReload.claim(queuedMessage.id, Date.now(), "duplicate-attempt"),
    ).resolves.toBeNull();
  });
});
