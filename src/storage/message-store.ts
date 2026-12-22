import {
  isC3Message,
  type C3Message,
  type C3MessageDirection,
} from "../c3/c3-messages";
import { openObjectStoreDatabase } from "./indexed-db";
import { isRecord } from "../guards";

const databaseVersion = 1;
const objectStoreName = "message-cache";
const cacheKey = "recent-messages";

export interface MessageCache {
  messages: CachedMessage[];
  username: string | null;
  nicknames: Record<string, string>;
  page: number;
  pageSize: number;
  total: number;
}

export interface CachedMessage extends C3Message {
  direction?: C3MessageDirection;
}

export interface MessageStore {
  load(): Promise<MessageCache>;
  save(cache: MessageCache): Promise<void>;
  clear(): Promise<void>;
}

export interface BrowserMessageStoreOptions {
  databaseName?: string;
  indexedDB?: IDBFactory;
}

export function createEmptyMessageCache(
  username: string | null = null,
): MessageCache {
  return {
    messages: [],
    username,
    nicknames: {},
    page: 0,
    pageSize: 25,
    total: 0,
  };
}

export function createBrowserMessageStore({
  databaseName = "40c3-messenger-messages",
  indexedDB = globalThis.indexedDB,
}: BrowserMessageStoreOptions = {}): MessageStore {
  if (!indexedDB) {
    throw new Error("IndexedDB is unavailable in this browser context.");
  }

  const database = openObjectStoreDatabase(
    indexedDB,
    databaseName,
    databaseVersion,
    objectStoreName,
  );

  return {
    async load() {
      const db = await database;
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(objectStoreName, "readonly");
        const request = transaction.objectStore(objectStoreName).get(cacheKey);
        let value: unknown;

        request.onsuccess = () => {
          value = request.result;
        };
        request.onerror = () => {
          reject(request.error ?? new Error("Could not read cached messages."));
        };
        transaction.oncomplete = () => {
          try {
            resolve(
              value === undefined
                ? createEmptyMessageCache()
                : parseMessageCache(value),
            );
          } catch (error) {
            reject(error);
          }
        };
        transaction.onerror = () => {
          reject(transaction.error ?? new Error("Could not read cached messages."));
        };
        transaction.onabort = () => {
          reject(transaction.error ?? new Error("Could not read cached messages."));
        };
      });
    },

    async save(cache) {
      const db = await database;
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(objectStoreName, "readwrite");
        transaction.objectStore(objectStoreName).put(cache, cacheKey);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => {
          reject(transaction.error ?? new Error("Could not save cached messages."));
        };
        transaction.onabort = () => {
          reject(transaction.error ?? new Error("Could not save cached messages."));
        };
      });
    },

    async clear() {
      const db = await database;
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(objectStoreName, "readwrite");
        transaction.objectStore(objectStoreName).delete(cacheKey);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => {
          reject(transaction.error ?? new Error("Could not clear cached messages."));
        };
        transaction.onabort = () => {
          reject(transaction.error ?? new Error("Could not clear cached messages."));
        };
      });
    },
  };
}

function parseMessageCache(value: unknown): MessageCache {
  if (
    !isRecord(value) ||
    !Array.isArray(value.messages) ||
    !value.messages.every(isCachedMessage) ||
    (value.username !== null && typeof value.username !== "string") ||
    !isNicknameMap(value.nicknames) ||
    !isNonNegativeInteger(value.page) ||
    !isPositiveInteger(value.pageSize) ||
    !isNonNegativeInteger(value.total)
  ) {
    throw new Error("The cached message data is invalid.");
  }

  return {
    messages: value.messages,
    username: value.username,
    nicknames: value.nicknames,
    page: value.page,
    pageSize: value.pageSize,
    total: value.total,
  };
}

function isNicknameMap(value: unknown): value is Record<string, string> {
  return (
    isRecord(value) &&
    Object.values(value).every((nickname) => typeof nickname === "string")
  );
}

function isCachedMessage(value: unknown): value is CachedMessage {
  return (
    isC3Message(value) &&
    (!("direction" in value) ||
      value.direction === undefined ||
      value.direction === "sent" ||
      value.direction === "received")
  );
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}
