import type { C3Message, C3MessageClient } from "../c3/c3-messages";
import type {
  PushAccessStore,
  PushPollTarget,
  PushSubscriptionData,
} from "./push-relay";
import { newMessagesPushPayload } from "../notifications/push-notification";

const emptyBaselineCursor = "baseline:empty";
const defaultPollIntervalMs = 150_000;
const defaultJitterRatio = 0.1;
const defaultMaxBackoffMs = 30 * 60 * 1000;

export interface PushNotificationSender {
  send(subscription: PushSubscriptionData, payload: string): Promise<void>;
}

export interface PushRelayTimer {
  schedule(
    callback: () => Promise<void>,
    delayMs: number,
  ): () => void;
}

export interface PushRelayWorkerOptions {
  store: PushAccessStore;
  messageClient: Pick<C3MessageClient, "listMessages">;
  pushSender: PushNotificationSender;
  pollIntervalMs?: number;
  jitterRatio?: number;
  maxBackoffMs?: number;
  random?: () => number;
  now?: () => number;
  timer?: PushRelayTimer;
  onError?: (error: unknown) => void;
}

export interface PushRelayWorker {
  establishBaseline(token: string): Promise<string>;
  pollOnce(): Promise<void>;
  start(): () => void;
}

export function createPushRelayWorker({
  store,
  messageClient,
  pushSender,
  pollIntervalMs = defaultPollIntervalMs,
  jitterRatio = defaultJitterRatio,
  maxBackoffMs = defaultMaxBackoffMs,
  random = Math.random,
  now = Date.now,
  timer = createSystemTimer(),
  onError = (error) => console.error("Push relay polling failed.", error),
}: PushRelayWorkerOptions): PushRelayWorker {
  let active = false;
  let cancelScheduled = () => {};
  const failedPolls = new Map<
    string,
    { failureCount: number; retryAt: number }
  >();

  const establishBaseline = async (token: string): Promise<string> => {
    const firstPage = await messageClient.listMessages(token, 1);
    const newestMessage = firstPage.data[0];
    return newestMessage
      ? cursorForMessage(newestMessage)
      : emptyBaselineCursor;
  };

  const pollToken = async (target: PushPollTarget): Promise<void> => {
    const subscriptions = await store.getSubscriptions(target.token);
    if (subscriptions.length === 0) return;

    if (target.cursor === null) {
      const baseline = await establishBaseline(target.token);
      for (const subscription of subscriptions) {
        await store.saveSubscriptionCursor(
          target.token,
          subscription.endpoint,
          baseline,
        );
      }
      await store.saveCursor(target.token, baseline);
      return;
    }

    const newMessages: C3Message[] = [];
    let foundCursor = target.cursor === emptyBaselineCursor;
    for (let pageNumber = 1; ; pageNumber += 1) {
      const page = await messageClient.listMessages(target.token, pageNumber);
      let reachedCursor = false;
      for (const message of page.data) {
        if (
          target.cursor !== emptyBaselineCursor &&
          cursorForMessage(message) === target.cursor
        ) {
          reachedCursor = true;
          break;
        }
        newMessages.push(message);
      }

      if (reachedCursor) {
        foundCursor = true;
        break;
      }
      if (
        page.data.length === 0 ||
        pageNumber * page.pagination.pageSize >= page.pagination.total
      ) {
        break;
      }
    }

    if (!foundCursor || newMessages.length === 0) return;

    const newCursor = cursorForMessage(newMessages[0]!);
    for (const subscription of subscriptions) {
      if (subscription.cursor === newCursor) continue;
      await pushSender.send(subscription, newMessagesPushPayload);
      await store.saveSubscriptionCursor(
        target.token,
        subscription.endpoint,
        newCursor,
      );
    }
    await store.saveCursor(target.token, newCursor);
  };

  const pollOnce = async (): Promise<void> => {
    const errors: unknown[] = [];
    const targets = await store.getPollTargets();
    const activeTokens = new Set(targets.map(({ token }) => token));
    for (const token of failedPolls.keys()) {
      if (!activeTokens.has(token)) failedPolls.delete(token);
    }

    const currentTime = now();
    for (const target of targets) {
      const previousFailure = failedPolls.get(target.token);
      if (previousFailure && previousFailure.retryAt > currentTime) continue;

      try {
        await pollToken(target);
        failedPolls.delete(target.token);
      } catch (error) {
        const failureCount = (previousFailure?.failureCount ?? 0) + 1;
        failedPolls.set(target.token, {
          failureCount,
          retryAt: currentTime + jitteredDelay(backoffDelay(failureCount)),
        });
        errors.push(error);
      }
    }
    if (errors.length === 1) throw errors[0];
    if (errors.length > 1) {
      throw new AggregateError(errors, "Push relay polling failed.");
    }
  };

  const scheduleNextPoll = (): void => {
    if (!active) return;
    cancelScheduled = timer.schedule(async () => {
      try {
        await pollOnce();
      } catch (error) {
        onError(error);
      } finally {
        scheduleNextPoll();
      }
    }, nextDelayMs());
  };

  const start = (): (() => void) => {
    if (!active) {
      active = true;
      scheduleNextPoll();
    }
    return () => {
      active = false;
      cancelScheduled();
    };
  };

  return { establishBaseline, pollOnce, start };

  function jitteredDelay(baseDelay: number): number {
    const jitterMultiplier = 1 + (random() * 2 - 1) * jitterRatio;
    return Math.min(
      maxBackoffMs,
      Math.max(0, Math.round(baseDelay * jitterMultiplier)),
    );
  }

  function backoffDelay(failureCount: number): number {
    return Math.min(maxBackoffMs, pollIntervalMs * 2 ** failureCount);
  }

  function nextDelayMs(): number {
    return jitteredDelay(pollIntervalMs);
  }
}

function cursorForMessage(message: C3Message): string {
  return JSON.stringify({ id: message.id, timestamp: message.timestamp });
}

function createSystemTimer(): PushRelayTimer {
  return {
    schedule(callback, delayMs) {
      const timeout = setTimeout(() => {
        void callback();
      }, delayMs);
      return () => clearTimeout(timeout);
    },
  };
}
