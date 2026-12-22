import type { Database } from "bun:sqlite";
import type { C3Transport } from "../c3/c3-transport";
import { isRecord } from "../guards";
import type { PushRelayState } from "../notifications/push-access";

const accessPath = "/api/push-access";
const configPath = "/api/push-config";
const tokenTable = "push_tokens";
const subscriptionTable = "push_subscriptions";
const fingerprintSalt = new TextEncoder().encode("40c3-messenger-push-relay-v1");
const fingerprintInfo = new TextEncoder().encode("push-token-fingerprint");
const encryptionInfo = new TextEncoder().encode("push-token-encryption");
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface PushSubscriptionData {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export interface PushSubscriptionTarget extends PushSubscriptionData {
  cursor: string | null;
}

export interface PushPollTarget {
  token: string;
  cursor: string | null;
}

export interface PushAccessStore {
  getState(token: string): Promise<PushRelayState>;
  register(
    token: string,
    subscription?: PushSubscriptionData,
    previousToken?: string,
    initialCursor?: string,
  ): Promise<void>;
  revoke(token: string): Promise<void>;
  getCursor(token: string): Promise<string | null>;
  saveCursor(token: string, cursor: string | null): Promise<void>;
  saveSubscriptionCursor(
    token: string,
    endpoint: string,
    cursor: string,
  ): Promise<void>;
  getPollTargets(): Promise<PushPollTarget[]>;
  getSubscriptions(token: string): Promise<PushSubscriptionTarget[]>;
}

export type PushTokenVerifier = (token: string) => Promise<void>;
export type PushBaselineInitializer = (token: string) => Promise<string>;

export interface PushRelayApiOptions {
  store: PushAccessStore;
  verifyToken: PushTokenVerifier;
  vapidPublicKey: string | null;
  establishBaseline?: PushBaselineInitializer;
}

interface SubscriptionRow {
  endpoint: string;
  p256dh: string;
  auth: string;
  cursor: string | null;
}

interface TokenRow {
  token_hash: string;
  encrypted_token: Uint8Array;
  cursor: string | null;
}

export class PushRelayApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "PushRelayApiError";
  }
}

export function parsePushTokenEncryptionKey(value: string): Uint8Array {
  let key: Uint8Array;
  try {
    key = Uint8Array.from(atob(value), (character) =>
      character.charCodeAt(0),
    );
  } catch {
    throw new Error("PUSH_TOKEN_ENCRYPTION_KEY must be base64-encoded.");
  }

  if (key.byteLength !== 32) {
    throw new Error(
      "PUSH_TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes.",
    );
  }
  return key;
}

export async function createPushAccessStore(
  database: Database,
  masterKey: Uint8Array,
): Promise<PushAccessStore> {
  if (masterKey.byteLength !== 32) {
    throw new Error("The push token encryption key must be 32 bytes.");
  }

  const keyBytes = new ArrayBuffer(32);
  new Uint8Array(keyBytes).set(masterKey);
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    "HKDF",
    false,
    ["deriveKey"],
  );
  const encryptionKey = await crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: fingerprintSalt,
      info: encryptionInfo,
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  const fingerprintKey = await crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: fingerprintSalt,
      info: fingerprintInfo,
    },
    keyMaterial,
    { name: "HMAC", hash: "SHA-256", length: 256 },
    false,
    ["sign"],
  );

  database.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS ${tokenTable} (
      token_hash TEXT PRIMARY KEY,
      encrypted_token BLOB NOT NULL,
      cursor TEXT
    );
    CREATE TABLE IF NOT EXISTS ${subscriptionTable} (
      token_hash TEXT NOT NULL REFERENCES ${tokenTable}(token_hash) ON DELETE CASCADE,
      endpoint TEXT NOT NULL,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      cursor TEXT,
      PRIMARY KEY (token_hash, endpoint)
    );
  `);
  const subscriptionColumns = database
    .query(`PRAGMA table_info(${subscriptionTable})`)
    .all() as Array<{ name: string }>;
  if (!subscriptionColumns.some(({ name }) => name === "cursor")) {
    database.exec(`ALTER TABLE ${subscriptionTable} ADD COLUMN cursor TEXT;`);
  }

  const fingerprint = async (token: string): Promise<string> => {
    const signature = await crypto.subtle.sign(
      "HMAC",
      fingerprintKey,
      encoder.encode(token),
    );
    return toHex(new Uint8Array(signature));
  };

  const encryptToken = async (
    token: string,
    tokenHash: string,
  ): Promise<Uint8Array> => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt(
      {
        name: "AES-GCM",
        iv,
        additionalData: encoder.encode(tokenHash),
      },
      encryptionKey,
      encoder.encode(token),
    );
    const value = new Uint8Array(iv.byteLength + encrypted.byteLength);
    value.set(iv);
    value.set(new Uint8Array(encrypted), iv.byteLength);
    return value;
  };

  const decryptToken = async (
    value: Uint8Array,
    tokenHash: string,
  ): Promise<string> => {
    if (value.byteLength <= 12) {
      throw new Error("A stored push token is invalid.");
    }
    try {
      const plaintext = await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: value.slice(0, 12),
          additionalData: encoder.encode(tokenHash),
        },
        encryptionKey,
        value.slice(12),
      );
      return decoder.decode(plaintext);
    } catch {
      throw new Error("A stored push token could not be decrypted.");
    }
  };

  return {
    async getState(token) {
      const tokenHash = await fingerprint(token);
      const row = database
        .query(
          `SELECT COUNT(*) AS device_count FROM ${subscriptionTable} WHERE token_hash = ?`,
        )
        .get(tokenHash) as { device_count: number } | null;
      const deviceCount = row?.device_count ?? 0;
      return { enabled: deviceCount > 0, deviceCount };
    },

    async register(token, subscription, previousToken, initialCursor) {
      const tokenHash = await fingerprint(token);
      const encryptedToken = await encryptToken(token, tokenHash);
      const previousHash =
        previousToken === undefined ? null : await fingerprint(previousToken);

      database.transaction(() => {
        const previousSubscriptions =
          previousHash && previousHash !== tokenHash
            ? (database
                .query(
                  `SELECT endpoint, p256dh, auth, cursor FROM ${subscriptionTable} WHERE token_hash = ?`,
                )
                .all(previousHash) as SubscriptionRow[])
            : null;
        if (previousSubscriptions && previousSubscriptions.length === 0) return;

        database
          .query(
            `INSERT INTO ${tokenTable} (token_hash, encrypted_token, cursor)
             VALUES (?, ?, ?)
             ON CONFLICT(token_hash) DO UPDATE SET encrypted_token = excluded.encrypted_token`,
          )
          .run(tokenHash, encryptedToken, initialCursor ?? null);

        if (previousHash && previousHash !== tokenHash) {
          const insertSubscription = database.prepare(
            `INSERT INTO ${subscriptionTable} (token_hash, endpoint, p256dh, auth, cursor)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(token_hash, endpoint)
             DO UPDATE SET
               p256dh = excluded.p256dh,
               auth = excluded.auth,
               cursor = COALESCE(${subscriptionTable}.cursor, excluded.cursor)`,
          );
          for (const previousSubscription of previousSubscriptions ?? []) {
            insertSubscription.run(
              tokenHash,
              previousSubscription.endpoint,
              previousSubscription.p256dh,
              previousSubscription.auth,
              previousSubscription.cursor,
            );
          }
          database
            .query(
              `UPDATE ${tokenTable}
               SET cursor = COALESCE(
                 cursor,
                 (SELECT cursor FROM ${tokenTable} WHERE token_hash = ?)
               )
               WHERE token_hash = ?`,
            )
            .run(previousHash, tokenHash);
          database
            .query(`DELETE FROM ${tokenTable} WHERE token_hash = ?`)
            .run(previousHash);
        }

        if (subscription) {
          const tokenRow = database
            .query(`SELECT cursor FROM ${tokenTable} WHERE token_hash = ?`)
            .get(tokenHash) as { cursor: string | null } | null;
          database
            .query(
              `INSERT INTO ${subscriptionTable} (token_hash, endpoint, p256dh, auth, cursor)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(token_hash, endpoint)
               DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth`,
            )
            .run(
              tokenHash,
              subscription.endpoint,
              subscription.keys.p256dh,
              subscription.keys.auth,
              tokenRow?.cursor ?? null,
            );
        }
      })();
    },

    async revoke(token) {
      const tokenHash = await fingerprint(token);
      database
        .query(`DELETE FROM ${tokenTable} WHERE token_hash = ?`)
        .run(tokenHash);
    },

    async getCursor(token) {
      const tokenHash = await fingerprint(token);
      const row = database
        .query(`SELECT cursor FROM ${tokenTable} WHERE token_hash = ?`)
        .get(tokenHash) as { cursor: string | null } | null;
      return row?.cursor ?? null;
    },

    async saveCursor(token, cursor) {
      const tokenHash = await fingerprint(token);
      const result = database
        .query(`UPDATE ${tokenTable} SET cursor = ? WHERE token_hash = ?`)
        .run(cursor, tokenHash);
      if (result.changes === 0) {
        throw new Error("Push access is not registered for this token.");
      }
    },

    async saveSubscriptionCursor(token, endpoint, cursor) {
      const tokenHash = await fingerprint(token);
      const result = database
        .query(
          `UPDATE ${subscriptionTable} SET cursor = ? WHERE token_hash = ? AND endpoint = ?`,
        )
        .run(cursor, tokenHash, endpoint);
      if (result.changes === 0) {
        throw new Error("Push subscription is not registered for this token.");
      }
    },

    async getPollTargets() {
      const rows = database
        .query(
          `SELECT token_hash, encrypted_token, cursor
           FROM ${tokenTable}
           WHERE EXISTS (
             SELECT 1 FROM ${subscriptionTable}
             WHERE ${subscriptionTable}.token_hash = ${tokenTable}.token_hash
           )`,
        )
        .all() as TokenRow[];
      const targets: PushPollTarget[] = [];
      for (const row of rows) {
        targets.push({
          token: await decryptToken(row.encrypted_token, row.token_hash),
          cursor: row.cursor,
        });
      }
      return targets;
    },

    async getSubscriptions(token) {
      const tokenHash = await fingerprint(token);
      const rows = database
        .query(
          `SELECT endpoint, p256dh, auth, cursor FROM ${subscriptionTable} WHERE token_hash = ?`,
        )
        .all(tokenHash) as SubscriptionRow[];
      return rows.map(({ endpoint, p256dh, auth, cursor }) => ({
        endpoint,
        keys: { p256dh, auth },
        cursor,
      }));
    },
  };
}

export function createPushRelayApi({
  store,
  verifyToken,
  vapidPublicKey,
  establishBaseline,
}: PushRelayApiOptions): (request: Request) => Promise<Response> {
  return async (request) => {
    const { pathname } = new URL(request.url);
    if (pathname === configPath) {
      if (request.method !== "GET") {
        return methodNotAllowed("GET");
      }
      if (!vapidPublicKey) {
        return errorResponse(503, "Push enrollment is not configured.");
      }
      return Response.json({ vapidPublicKey });
    }
    if (pathname !== accessPath) {
      return errorResponse(404, "Not found.");
    }
    if (!["GET", "PUT", "DELETE"].includes(request.method)) {
      return methodNotAllowed("GET, PUT, DELETE");
    }

    try {
      const token = readBearerToken(request);
      if (request.method === "GET") {
        return Response.json(await store.getState(token));
      }
      if (request.method === "DELETE") {
        await store.revoke(token);
        return Response.json(await store.getState(token));
      }

      const { subscription, previousToken } = await readEnrollmentBody(request);
      await verifyToken(token);
      const currentState = await store.getState(token);
      let initialCursor: string | undefined;
      if (
        subscription &&
        !previousToken &&
        !currentState.enabled &&
        establishBaseline
      ) {
        try {
          initialCursor = await establishBaseline(token);
        } catch {
          throw new PushRelayApiError(
            503,
            "The initial Message baseline could not be established.",
          );
        }
      }
      await store.register(
        token,
        subscription,
        previousToken,
        initialCursor,
      );
      return Response.json(await store.getState(token));
    } catch (error) {
      if (error instanceof PushRelayApiError) {
        return errorResponse(error.status, error.message);
      }
      throw error;
    }
  };
}

export function createC3PushTokenVerifier(
  transport: C3Transport,
): PushTokenVerifier {
  return async (token) => {
    const authorization = `Bearer ${token}`;
    const account = await requestC3Access(
      transport,
      "/congress/2026/auth/me/",
      authorization,
      "The 40C3 token could not be validated.",
    );
    if (!account.ok) {
      throw new PushRelayApiError(
        account.status === 401 || account.status === 403 ? account.status : 503,
        account.status === 401 || account.status === 403
          ? "The 40C3 token is invalid or unavailable."
          : "40C3 token validation is temporarily unavailable.",
      );
    }

    const messages = await requestC3Access(
      transport,
      "/congress/2026/messages/?pageSize=1",
      authorization,
      "Message access could not be checked.",
    );
    if (messages.status === 403) {
      throw new PushRelayApiError(
        403,
        "The token must include 40C3 Message access.",
      );
    }
    if (!messages.ok) {
      throw new PushRelayApiError(
        messages.status === 401 ? 401 : 503,
        "40C3 Message access could not be verified.",
      );
    }
  };
}

async function requestC3Access(
  transport: C3Transport,
  path: string,
  authorization: string,
  errorMessage: string,
): Promise<Response> {
  try {
    return await transport.request(path, {
      headers: { Authorization: authorization },
    });
  } catch {
    throw new PushRelayApiError(503, errorMessage);
  }
}

function readBearerToken(request: Request): string {
  const value = request.headers.get("Authorization");
  const match = value?.match(/^Bearer (\S+)$/);
  if (!match) {
    throw new PushRelayApiError(
      401,
      "A 40C3 Bearer token is required.",
    );
  }
  return match[1];
}

async function readEnrollmentBody(
  request: Request,
): Promise<{
  subscription?: PushSubscriptionData;
  previousToken?: string;
}> {
  if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json")) {
    throw new PushRelayApiError(415, "A JSON enrollment body is required.");
  }
  const contentLength = Number(request.headers.get("Content-Length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > 16_384) {
    throw new PushRelayApiError(413, "The enrollment request is too large.");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new PushRelayApiError(400, "The enrollment request is invalid.");
  }
  if (!isRecord(body)) {
    throw new PushRelayApiError(400, "The enrollment request is invalid.");
  }

  let previousToken: string | undefined;
  if (body.previousToken !== undefined) {
    if (
      typeof body.previousToken !== "string" ||
      body.previousToken.trim() === "" ||
      /\s/.test(body.previousToken)
    ) {
      throw new PushRelayApiError(400, "The previous 40C3 token is invalid.");
    }
    previousToken = body.previousToken;
  }

  const subscription =
    body.subscription === undefined
      ? undefined
      : readPushSubscription(body.subscription);
  if (!subscription && !previousToken) {
    throw new PushRelayApiError(400, "A push subscription is required.");
  }
  return { subscription, previousToken };
}

function readPushSubscription(value: unknown): PushSubscriptionData {
  if (
    !isRecord(value) ||
    typeof value.endpoint !== "string" ||
    typeof value.keys !== "object" ||
    value.keys === null ||
    !isRecord(value.keys) ||
    typeof value.keys.p256dh !== "string" ||
    typeof value.keys.auth !== "string"
  ) {
    throw new PushRelayApiError(400, "The browser push subscription is invalid.");
  }

  let endpoint: URL;
  try {
    endpoint = new URL(value.endpoint);
  } catch {
    throw new PushRelayApiError(400, "The browser push subscription is invalid.");
  }
  if (
    endpoint.protocol !== "https:" ||
    value.keys.p256dh.length === 0 ||
    value.keys.auth.length === 0 ||
    value.keys.p256dh.length > 512 ||
    value.keys.auth.length > 512
  ) {
    throw new PushRelayApiError(400, "The browser push subscription is invalid.");
  }
  return {
    endpoint: endpoint.href,
    keys: { p256dh: value.keys.p256dh, auth: value.keys.auth },
  };
}

function methodNotAllowed(allowed: string): Response {
  return errorResponse(405, "Method not allowed.", {
    Allow: allowed,
  });
}

function errorResponse(
  status: number,
  message: string,
  headers?: HeadersInit,
): Response {
  return Response.json(
    { error: message },
    { status, headers },
  );
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
