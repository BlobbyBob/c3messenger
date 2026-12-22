import { Database } from "bun:sqlite";
import { describe, expect, it } from "bun:test";
import {
  createC3MessageClient,
  type C3Message,
} from "../c3/c3-messages";
import { createC3Transport } from "../c3/c3-transport";
import {
  createPushAccessStore,
  createPushRelayApi,
  type PushSubscriptionData,
} from "./push-relay";
import { createPushRelayWorker } from "./push-relay-worker";

describe("push relay polling", () => {
  it("baselines enrollment, fans out generic alerts, and resumes without persisting Message contents", async () => {
    const database = new Database(":memory:");
    const token = "participant-token";
    const store = await createPushAccessStore(
      database,
      new Uint8Array(32).fill(71),
    );
    let messages = [message("old-message")];
    const requestedPages: number[] = [];
    const messageClient = createC3MessageClient(
      createC3Transport({
        baseUrl: "https://api.c3.test/",
        fetchImpl: async (input, init) => {
          const url = new URL(String(input));
          expect(new Headers(init?.headers).get("Authorization")).toBe(
            `Bearer ${token}`,
          );
          const page = Number(url.searchParams.get("page"));
          requestedPages.push(page);
          const pageSize = Number(url.searchParams.get("pageSize"));
          const start = (page - 1) * pageSize;
          return Response.json({
            data: messages.slice(start, start + pageSize),
            pagination: { page_size: pageSize, page, total: messages.length },
          });
        },
      }),
    );
    const deliveries: Array<{
      endpoint: string;
      payload: string;
    }> = [];
    const worker = createPushRelayWorker({
      store,
      messageClient,
      pushSender: {
        async send(subscription, payload) {
          deliveries.push({ endpoint: subscription.endpoint, payload });
        },
      },
    });
    const api = createPushRelayApi({
      store,
      verifyToken: async () => {},
      vapidPublicKey: "public-vapid-key",
      establishBaseline: worker.establishBaseline,
    });

    await registerSubscription(api, token, "device-1");
    await registerSubscription(api, token, "device-2");
    expect(await store.getCursor(token)).toBe(
      JSON.stringify({
        id: "old-message",
        timestamp: "2026-12-21T18:00:00Z",
      }),
    );

    messages = [
      ...Array.from({ length: 26 }, (_, index) =>
        message(
          `new-message-${index}`,
          `2026-12-21T19:${String(index).padStart(2, "0")}:00Z`,
        ),
      ).reverse(),
      message("old-message"),
    ];

    await worker.pollOnce();

    expect(requestedPages.slice(-2)).toEqual([1, 2]);
    expect(deliveries).toEqual([
      {
        endpoint: "https://push.example.test/device-1",
        payload: '{"type":"new-messages"}',
      },
      {
        endpoint: "https://push.example.test/device-2",
        payload: '{"type":"new-messages"}',
      },
    ]);
    expect(await store.getCursor(token)).toBe(
      JSON.stringify({
        id: "new-message-25",
        timestamp: "2026-12-21T19:25:00Z",
      }),
    );

    const tables = database
      .query(
        "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
      )
      .all() as Array<{ name: string }>;
    expect(tables.map(({ name }) => name)).toEqual([
      "push_subscriptions",
      "push_tokens",
    ]);
    const persistedRows = JSON.stringify([
      database.query("SELECT * FROM push_tokens").all(),
      database.query("SELECT * FROM push_subscriptions").all(),
    ]);
    expect(persistedRows).not.toContain("Private subject");
    expect(persistedRows).not.toContain("Private body");

    const restartedStore = await createPushAccessStore(
      database,
      new Uint8Array(32).fill(71),
    );
    const restartedWorker = createPushRelayWorker({
      store: restartedStore,
      messageClient,
      pushSender: {
        async send(subscription, payload) {
          deliveries.push({ endpoint: subscription.endpoint, payload });
        },
      },
    });
    await restartedWorker.pollOnce();
    expect(deliveries).toHaveLength(2);

    database.close();
  });

  it("does not resend a successful device alert when another device fails", async () => {
    const database = new Database(":memory:");
    const token = "partial-fanout-token";
    const key = new Uint8Array(32).fill(72);
    const store = await createPushAccessStore(database, key);
    let messages = [message("baseline-message")];
    const messageClient = createMessageClient(token, () => messages);
    const attempts: string[] = [];
    let failSecondDevice = true;
    const sender = {
      async send(subscription: PushSubscriptionData) {
        attempts.push(subscription.endpoint);
        if (
          failSecondDevice &&
          subscription.endpoint.endsWith("device-2")
        ) {
          failSecondDevice = false;
          throw new Error("The second device is temporarily unavailable.");
        }
      },
    };
    const worker = createPushRelayWorker({
      store,
      messageClient,
      pushSender: sender,
    });
    const api = createPushRelayApi({
      store,
      verifyToken: async () => {},
      vapidPublicKey: "public-vapid-key",
      establishBaseline: worker.establishBaseline,
    });
    await registerSubscription(api, token, "device-1");
    await registerSubscription(api, token, "device-2");
    messages = [message("new-message", "2026-12-21T19:00:00Z"), ...messages];

    await expect(worker.pollOnce()).rejects.toThrow(
      "The second device is temporarily unavailable.",
    );
    expect(attempts).toEqual([
      "https://push.example.test/device-1",
      "https://push.example.test/device-2",
    ]);

    const restartedStore = await createPushAccessStore(database, key);
    const restartedWorker = createPushRelayWorker({
      store: restartedStore,
      messageClient,
      pushSender: sender,
    });
    await restartedWorker.pollOnce();

    expect(attempts).toEqual([
      "https://push.example.test/device-1",
      "https://push.example.test/device-2",
      "https://push.example.test/device-2",
    ]);
    expect(await restartedStore.getCursor(token)).toBe(
      JSON.stringify({
        id: "new-message",
        timestamp: "2026-12-21T19:00:00Z",
      }),
    );
    await restartedWorker.pollOnce();
    expect(attempts).toHaveLength(3);
    database.close();
  });

  it("treats an empty inbox at enrollment as a baseline, not as historical activity", async () => {
    const database = new Database(":memory:");
    const token = "empty-inbox-token";
    const store = await createPushAccessStore(
      database,
      new Uint8Array(32).fill(73),
    );
    let messages: C3Message[] = [];
    const messageClient = createMessageClient(token, () => messages);
    const deliveries: string[] = [];
    const worker = createPushRelayWorker({
      store,
      messageClient,
      pushSender: {
        async send(_subscription, payload) {
          deliveries.push(payload);
        },
      },
    });
    const api = createPushRelayApi({
      store,
      verifyToken: async () => {},
      vapidPublicKey: "public-vapid-key",
      establishBaseline: worker.establishBaseline,
    });

    await registerSubscription(api, token, "device-1");
    expect(await store.getCursor(token)).toBe("baseline:empty");

    messages = [message("arrived-after-enrollment")];
    await worker.pollOnce();

    expect(deliveries).toEqual(['{"type":"new-messages"}']);
    database.close();
  });

  it("does not enroll a device when the initial Message baseline cannot be read", async () => {
    const database = new Database(":memory:");
    const token = "baseline-failure-token";
    const store = await createPushAccessStore(
      database,
      new Uint8Array(32).fill(77),
    );
    const worker = createPushRelayWorker({
      store,
      messageClient: createMessageClient(token, () => [], () => true),
      pushSender: { async send() {} },
    });
    const api = createPushRelayApi({
      store,
      verifyToken: async () => {},
      vapidPublicKey: "public-vapid-key",
      establishBaseline: worker.establishBaseline,
    });

    const response = await api(
      new Request("https://relay.example.test/api/push-access", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ subscription: subscription("device-1") }),
      }),
    );

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: "The initial Message baseline could not be established.",
    });
    expect(await store.getState(token)).toEqual({
      enabled: false,
      deviceCount: 0,
    });
    database.close();
  });

  it("backs off after polling failures and resumes the target cadence after success", async () => {
    const database = new Database(":memory:");
    const token = "retry-token";
    const store = await createPushAccessStore(
      database,
      new Uint8Array(32).fill(79),
    );
    await store.register(
      token,
      subscription("device-1"),
      undefined,
      "baseline:empty",
    );
    let shouldFail = true;
    let pollingRequests = 0;
    const messageClient = createMessageClient(
      token,
      () => [],
      () => shouldFail,
      () => {
        pollingRequests += 1;
      },
    );
    const scheduled: Array<{
      callback: () => Promise<void>;
      delay: number;
    }> = [];
    const errors: unknown[] = [];
    let currentTime = 0;
    const worker = createPushRelayWorker({
      store,
      messageClient,
      pushSender: { async send() {} },
      random: () => 1,
      now: () => currentTime,
      onError: (error) => errors.push(error),
      timer: {
        schedule(callback, delay) {
          scheduled.push({ callback, delay });
          return () => {};
        },
      },
    });

    const stop = worker.start();
    expect(scheduled[0]?.delay).toBe(165_000);

    await scheduled[0]!.callback();
    expect(errors).toHaveLength(1);
    expect(pollingRequests).toBe(1);
    expect(scheduled[1]?.delay).toBe(165_000);

    currentTime = 165_000;
    await scheduled[1]!.callback();
    expect(pollingRequests).toBe(1);

    currentTime = 330_000;
    shouldFail = false;
    await scheduled[2]!.callback();
    expect(pollingRequests).toBe(2);
    expect(errors).toHaveLength(1);
    expect(scheduled[3]?.delay).toBe(165_000);
    stop();
    database.close();
  });
});

function createMessageClient(
  token: string,
  getMessages: () => C3Message[],
  shouldFail: () => boolean = () => false,
  onRequest: () => void = () => {},
) {
  return createC3MessageClient(
    createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        onRequest();
        const url = new URL(String(input));
        expect(new Headers(init?.headers).get("Authorization")).toBe(
          `Bearer ${token}`,
        );
        if (shouldFail()) throw new Error("The 40C3 API is unavailable.");
        const page = Number(url.searchParams.get("page"));
        const pageSize = Number(url.searchParams.get("pageSize"));
        const messages = getMessages();
        const start = (page - 1) * pageSize;
        return Response.json({
          data: messages.slice(start, start + pageSize),
          pagination: { page_size: pageSize, page, total: messages.length },
        });
      },
    }),
  );
}

function message(
  id: string,
  timestamp = "2026-12-21T18:00:00Z",
): C3Message {
  return {
    id,
    timestamp,
    subject: `Private subject ${id}`,
    body: `Private body ${id}`,
    sender: { username: "lin" },
    recipient: { username: "ada" },
  };
}

function subscription(device: string): PushSubscriptionData {
  return {
    endpoint: `https://push.example.test/${device}`,
    keys: { p256dh: "AQIDBA", auth: "BQYHCA" },
  };
}

async function registerSubscription(
  api: (request: Request) => Promise<Response>,
  token: string,
  device: string,
): Promise<void> {
  const response = await api(
    new Request("https://relay.example.test/api/push-access", {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ subscription: subscription(device) }),
    }),
  );
  expect(response.status).toBe(200);
}
