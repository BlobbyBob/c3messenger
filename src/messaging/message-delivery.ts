import { C3ApiError } from "../c3/c3-auth";
import type { C3Message, C3MessageClient } from "../c3/c3-messages";
import type { MessageOutbox, OutboxMessage } from "../storage/outbox-store";

export interface OutboxDeliveryResult {
  id: string;
  status: "accepted" | "rate-limited" | "failed" | "uncertain";
  message?: C3Message;
  error?: string;
  nextAttemptAt?: number | null;
  httpStatus?: number;
}

export interface DeliverQueuedMessagesOptions {
  outbox: MessageOutbox;
  messageClient: C3MessageClient;
  token: string;
  username: string | null;
  now?: () => number;
}

export async function deliverQueuedMessages({
  outbox,
  messageClient,
  token,
  username,
  now = Date.now,
}: DeliverQueuedMessagesOptions): Promise<OutboxDeliveryResult[]> {
  const pending = await outbox.list();
  const results: OutboxDeliveryResult[] = [];

  for (const message of pending) {
    if (
      message.senderUsername !== username ||
      (message.status !== "queued" && message.status !== "rate-limited")
    ) {
      continue;
    }

    const attemptId = crypto.randomUUID();
    const claimed = await outbox.claim(message.id, now(), attemptId);
    if (!claimed) continue;

    let acceptedMessage: C3Message;
    try {
      acceptedMessage = await messageClient.sendMessage(
        token,
        claimed.recipientUsername,
        claimed.body,
      );
    } catch (error) {
      const failure = classifySendFailure(error, now());
      await outbox.updateAttempt({
        ...claimed,
        status: failure.status,
        nextAttemptAt: failure.nextAttemptAt ?? null,
        error: failure.message,
      });
      results.push({
        id: claimed.id,
        status: failure.status,
        error: failure.message,
        nextAttemptAt: failure.nextAttemptAt,
        httpStatus: failure.httpStatus,
      });
      continue;
    }

    await outbox.updateAttempt({
      ...claimed,
      status: "accepted",
      nextAttemptAt: null,
      error: null,
      acceptedMessage,
    });
    results.push({
      id: claimed.id,
      status: "accepted",
      message: acceptedMessage,
    });
  }

  return results;
}

function classifySendFailure(
  error: unknown,
  now: number,
): {
  status: "rate-limited" | "failed" | "uncertain";
  message: string;
  nextAttemptAt?: number | null;
  httpStatus?: number;
} {
  if (error instanceof C3ApiError && error.status === 429) {
    return {
      status: "rate-limited",
      message: error.message,
      nextAttemptAt: parseRetryAfter(error.retryAfter, now),
      httpStatus: error.status,
    };
  }

  if (
    error instanceof C3ApiError &&
    ((error.status !== undefined && error.status >= 400 && error.status < 500) ||
      error.status === 503)
  ) {
    return {
      status: "failed",
      message: error.message,
      httpStatus: error.status,
    };
  }

  return {
    status: "uncertain",
    message:
      "Delivery could not be confirmed. Check your Messages before trying again.",
  };
}

function parseRetryAfter(value: string | undefined, now: number): number | null {
  if (!value) return null;

  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    const retryAt = now + seconds * 1_000;
    return Number.isFinite(retryAt) ? retryAt : null;
  }

  const retryAt = Date.parse(trimmed);
  return Number.isNaN(retryAt) ? null : Math.max(now, retryAt);
}
