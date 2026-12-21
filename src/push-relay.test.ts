import { Database } from "bun:sqlite";
import { afterEach, describe, expect, it } from "bun:test";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  PushRelayApiError,
  createC3PushTokenVerifier,
  createPushAccessStore,
  createPushRelayApi,
} from "./push-relay";

describe("push relay enrollment API", () => {
  const databases: Database[] = [];
  const databasePaths: string[] = [];

  afterEach(() => {
    for (const database of databases) database.close();
    for (const databasePath of databasePaths) {
      rmSync(databasePath, { force: true });
    }
    databases.length = 0;
    databasePaths.length = 0;
  });

  it("verifies and stores a protected token with its device subscription", async () => {
    const database = new Database(":memory:");
    databases.push(database);
    const token = "participant-api-token";
    const store = await createPushAccessStore(
      database,
      new Uint8Array(32).fill(23),
    );
    const verifiedTokens: string[] = [];
    const api = createPushRelayApi({
      store,
      vapidPublicKey: "public-vapid-key",
      verifyToken: async (candidate) => {
        verifiedTokens.push(candidate);
      },
    });

    const enrollment = await api(
      new Request("https://relay.example.test/api/push-access", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          subscription: {
            endpoint: "https://push.example.test/subscription-1",
            keys: { p256dh: "AQIDBA", auth: "BQYHCA" },
          },
        }),
      }),
    );

    expect(enrollment.status).toBe(200);
    expect(await enrollment.json()).toEqual({
      enabled: true,
      deviceCount: 1,
    });
    expect(verifiedTokens).toEqual([token]);

    const stateResponse = await api(
      new Request("https://relay.example.test/api/push-access", {
        headers: { Authorization: `Bearer ${token}` },
      }),
    );
    expect(stateResponse.status).toBe(200);
    expect(await stateResponse.json()).toEqual({
      enabled: true,
      deviceCount: 1,
    });

    const storeWithDifferentKey = await createPushAccessStore(
      database,
      new Uint8Array(32).fill(24),
    );
    await expect(storeWithDifferentKey.getPollTargets()).rejects.toThrow(
      "A stored push token could not be decrypted.",
    );
  });

  it("serves the configured VAPID public key", async () => {
    const database = new Database(":memory:");
    databases.push(database);
    const store = await createPushAccessStore(
      database,
      new Uint8Array(32).fill(27),
    );
    const api = createPushRelayApi({
      store,
      vapidPublicKey: "public-vapid-key",
      verifyToken: async () => {},
    });

    const response = await api(
      new Request("https://relay.example.test/api/push-config"),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      vapidPublicKey: "public-vapid-key",
    });
  });

  it("persists multiple device subscriptions and the cursor across restarts", async () => {
    const path = join(
      tmpdir(),
      `40c3-push-relay-${crypto.randomUUID()}.sqlite`,
    );
    databasePaths.push(path);
    const token = "participant-api-token";
    const key = new Uint8Array(32).fill(31);
    const firstDatabase = new Database(path);
    databases.push(firstDatabase);
    const firstStore = await createPushAccessStore(firstDatabase, key);
    const firstApi = createPushRelayApi({
      store: firstStore,
      vapidPublicKey: "public-vapid-key",
      verifyToken: async () => {},
    });

    await registerSubscription(firstApi, token, "device-1");
    await registerSubscription(firstApi, token, "device-2");
    await firstStore.saveCursor(token, "message-cursor-42");
    firstDatabase.close();

    const secondDatabase = new Database(path);
    databases.push(secondDatabase);
    const secondStore = await createPushAccessStore(secondDatabase, key);
    const secondApi = createPushRelayApi({
      store: secondStore,
      vapidPublicKey: "public-vapid-key",
      verifyToken: async () => {},
    });

    const stateResponse = await secondApi(
      new Request("https://relay.example.test/api/push-access", {
        headers: { Authorization: `Bearer ${token}` },
      }),
    );
    expect(await stateResponse.json()).toEqual({
      enabled: true,
      deviceCount: 2,
    });
    expect(await secondStore.getCursor(token)).toBe("message-cursor-42");
    expect(await secondStore.getPollTargets()).toEqual([
      { token, cursor: "message-cursor-42" },
    ]);
  });

  it("adds delivery cursors to an existing relay database", async () => {
    const database = new Database(":memory:");
    databases.push(database);
    database.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE push_tokens (
        token_hash TEXT PRIMARY KEY,
        encrypted_token BLOB NOT NULL,
        cursor TEXT
      );
      CREATE TABLE push_subscriptions (
        token_hash TEXT NOT NULL REFERENCES push_tokens(token_hash) ON DELETE CASCADE,
        endpoint TEXT NOT NULL,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        PRIMARY KEY (token_hash, endpoint)
      );
    `);

    const store = await createPushAccessStore(
      database,
      new Uint8Array(32).fill(37),
    );
    await store.register(
      "existing-participant-token",
      {
        endpoint: "https://push.example.test/existing-device",
        keys: { p256dh: "AQIDBA", auth: "BQYHCA" },
      },
      undefined,
      "baseline:empty",
    );

    await expect(
      store.getSubscriptions("existing-participant-token"),
    ).resolves.toEqual([
      {
        endpoint: "https://push.example.test/existing-device",
        keys: { p256dh: "AQIDBA", auth: "BQYHCA" },
        cursor: "baseline:empty",
      },
    ]);
    database.close();
  });

  it("moves all devices and the cursor to a validated replacement token", async () => {
    const database = new Database(":memory:");
    databases.push(database);
    const oldToken = "old-participant-token";
    const newToken = "new-participant-token";
    const store = await createPushAccessStore(
      database,
      new Uint8Array(32).fill(47),
    );
    const api = createPushRelayApi({
      store,
      vapidPublicKey: "public-vapid-key",
      verifyToken: async () => {},
    });

    await registerSubscription(api, oldToken, "device-1");
    await registerSubscription(api, oldToken, "device-2");
    await store.saveCursor(oldToken, "message-cursor-9");

    const replacement = await api(
      new Request("https://relay.example.test/api/push-access", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${newToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          previousToken: oldToken,
          subscription: {
            endpoint: "https://push.example.test/device-3",
            keys: { p256dh: "AQIDBA", auth: "BQYHCA" },
          },
        }),
      }),
    );
    expect(replacement.status).toBe(200);
    expect(await store.getState(oldToken)).toEqual({
      enabled: false,
      deviceCount: 0,
    });
    expect(await store.getState(newToken)).toEqual({
      enabled: true,
      deviceCount: 3,
    });
    expect(await store.getPollTargets()).toEqual([
      { token: newToken, cursor: "message-cursor-9" },
    ]);
  });

  it("revokes all subscriptions for a token", async () => {
    const database = new Database(":memory:");
    databases.push(database);
    const token = "participant-token";
    const store = await createPushAccessStore(
      database,
      new Uint8Array(32).fill(53),
    );
    const api = createPushRelayApi({
      store,
      vapidPublicKey: "public-vapid-key",
      verifyToken: async () => {},
    });

    await registerSubscription(api, token, "device-1");
    await registerSubscription(api, token, "device-2");
    await store.saveCursor(token, "message-cursor-9");
    const revoked = await api(
      new Request("https://relay.example.test/api/push-access", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      }),
    );
    expect(revoked.status).toBe(200);
    expect(await revoked.json()).toEqual({
      enabled: false,
      deviceCount: 0,
    });
    expect(await store.getState(token)).toEqual({
      enabled: false,
      deviceCount: 0,
    });
    expect(await store.getPollTargets()).toEqual([]);
  });

  it("keeps the previous token active when replacement validation fails", async () => {
    const database = new Database(":memory:");
    databases.push(database);
    const oldToken = "old-participant-token";
    const newToken = "invalid-replacement-token";
    const store = await createPushAccessStore(
      database,
      new Uint8Array(32).fill(59),
    );
    const api = createPushRelayApi({
      store,
      vapidPublicKey: "public-vapid-key",
      verifyToken: async (token) => {
        if (token === newToken) {
          throw new PushRelayApiError(401, "The 40C3 token is invalid.");
        }
      },
    });

    await registerSubscription(api, oldToken, "device-1");
    const replacement = await api(
      new Request("https://relay.example.test/api/push-access", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${newToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          previousToken: oldToken,
          subscription: {
            endpoint: "https://push.example.test/device-2",
            keys: { p256dh: "AQIDBA", auth: "BQYHCA" },
          },
        }),
      }),
    );

    expect(replacement.status).toBe(401);
    expect(await store.getState(oldToken)).toEqual({
      enabled: true,
      deviceCount: 1,
    });
    expect(await store.getState(newToken)).toEqual({
      enabled: false,
      deviceCount: 0,
    });
  });

  it("does not persist a replacement token when the previous token has no enrollment", async () => {
    const database = new Database(":memory:");
    databases.push(database);
    const oldToken = "old-participant-token";
    const newToken = "new-participant-token";
    const store = await createPushAccessStore(
      database,
      new Uint8Array(32).fill(61),
    );
    const api = createPushRelayApi({
      store,
      vapidPublicKey: "public-vapid-key",
      verifyToken: async () => {},
    });
    const replacement = await api(
      new Request("https://relay.example.test/api/push-access", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${newToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ previousToken: oldToken }),
      }),
    );

    expect(replacement.status).toBe(200);
    expect(await replacement.json()).toEqual({
      enabled: false,
      deviceCount: 0,
    });
    await expect(store.saveCursor(newToken, "unexpected-cursor")).rejects.toThrow(
      "Push access is not registered for this token.",
    );
  });

  it("requires both a valid token and Message access before enrollment", async () => {
    const requests: Array<{ path: string; authorization: string | null }> = [];
    const verifyToken = createC3PushTokenVerifier({
      request: async (path, init) => {
        requests.push({
          path,
          authorization: new Headers(init?.headers).get("Authorization"),
        });
        return path.includes("/messages/")
          ? Response.json({}, { status: 403 })
          : Response.json({ data: { user: { username: "ada" } } });
      },
    });

    await expect(verifyToken("participant-token")).rejects.toMatchObject({
      status: 403,
    });
    expect(requests).toEqual([
      {
        path: "/congress/2026/auth/me/",
        authorization: "Bearer participant-token",
      },
      {
        path: "/congress/2026/messages/?pageSize=1",
        authorization: "Bearer participant-token",
      },
    ]);
  });
});

async function registerSubscription(
  api: (request: Request) => Promise<Response>,
  token: string,
  subscriptionId: string,
): Promise<void> {
  const response = await api(
    new Request("https://relay.example.test/api/push-access", {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        subscription: {
          endpoint: `https://push.example.test/${subscriptionId}`,
          keys: { p256dh: "AQIDBA", auth: "BQYHCA" },
        },
      }),
    }),
  );
  expect(response.status).toBe(200);
}
