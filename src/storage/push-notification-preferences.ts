import { openObjectStoreDatabase } from "./indexed-db";
import { isRecord } from "../guards";

const databaseVersion = 1;
const objectStoreName = "notification-preferences";
const previewsEnabledKey = "previews-enabled";
const messageCursorKeyPrefix = "message-cursor:";

export interface MessageNotificationCursor {
  timestamp: number;
  messageIds: string[];
}

export interface PushNotificationPreferencesStore {
  getPreviewsEnabled(): Promise<boolean>;
  setPreviewsEnabled(enabled: boolean): Promise<void>;
  getMessageCursor(username: string): Promise<MessageNotificationCursor | null>;
  saveMessageCursor(
    username: string,
    cursor: MessageNotificationCursor,
  ): Promise<void>;
  clear(): Promise<void>;
}

export interface BrowserPushNotificationPreferencesStoreOptions {
  databaseName?: string;
  indexedDB?: IDBFactory;
}

export function createBrowserPushNotificationPreferencesStore({
  databaseName = "40c3-messenger-notifications",
  indexedDB = globalThis.indexedDB,
}: BrowserPushNotificationPreferencesStoreOptions = {}): PushNotificationPreferencesStore {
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
    getPreviewsEnabled() {
      return readStoredValue(database, previewsEnabledKey, (value) => {
        if (value === undefined || value === null) return false;
        if (typeof value !== "boolean") {
          throw new Error("The notification preview preference is invalid.");
        }
        return value;
      });
    },

    setPreviewsEnabled(enabled) {
      return writeStoredValue(
        database,
        previewsEnabledKey,
        enabled,
        "Could not save the notification preview preference.",
      );
    },

    getMessageCursor(username) {
      return readStoredValue(
        database,
        messageCursorKey(username),
        parseMessageNotificationCursor,
      );
    },

    saveMessageCursor(username, cursor) {
      if (!isMessageNotificationCursor(cursor)) {
        throw new Error("The notification cursor is invalid.");
      }
      return writeStoredValue(
        database,
        messageCursorKey(username),
        { timestamp: cursor.timestamp, messageIds: [...cursor.messageIds] },
        "Could not save the notification cursor.",
      );
    },

    clear() {
      return database.then(
        (db) =>
          new Promise<void>((resolve, reject) => {
            const transaction = db.transaction(objectStoreName, "readwrite");
            transaction.objectStore(objectStoreName).clear();
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => {
              reject(
                transaction.error ??
                  new Error("Could not clear notification preferences."),
              );
            };
            transaction.onabort = () => {
              reject(
                transaction.error ??
                  new Error("Could not clear notification preferences."),
              );
            };
          }),
      );
    },
  };
}

function messageCursorKey(username: string): string {
  if (username.trim().length === 0) {
    throw new Error("A participant username is required for a notification cursor.");
  }
  return `${messageCursorKeyPrefix}${username}`;
}

function readStoredValue<T>(
  database: Promise<IDBDatabase>,
  key: string,
  parse: (value: unknown) => T,
): Promise<T> {
  return database.then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(objectStoreName, "readonly");
        const request = transaction.objectStore(objectStoreName).get(key);
        let value: unknown;

        request.onsuccess = () => {
          value = request.result;
        };
        request.onerror = () => {
          reject(
            request.error ??
              new Error("Could not read notification preferences."),
          );
        };
        transaction.oncomplete = () => {
          try {
            resolve(parse(value));
          } catch (error) {
            reject(error);
          }
        };
        transaction.onerror = () => {
          reject(
            transaction.error ??
              new Error("Could not read notification preferences."),
          );
        };
        transaction.onabort = () => {
          reject(
            transaction.error ??
              new Error("Could not read notification preferences."),
          );
        };
      }),
  );
}

function writeStoredValue(
  database: Promise<IDBDatabase>,
  key: string,
  value: unknown,
  errorMessage: string,
): Promise<void> {
  return database.then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(objectStoreName, "readwrite");
        transaction.objectStore(objectStoreName).put(value, key);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => {
          reject(transaction.error ?? new Error(errorMessage));
        };
        transaction.onabort = () => {
          reject(transaction.error ?? new Error(errorMessage));
        };
      }),
  );
}

function parseMessageNotificationCursor(
  value: unknown,
): MessageNotificationCursor | null {
  if (value === undefined || value === null) return null;
  if (!isMessageNotificationCursor(value)) {
    throw new Error("The stored notification cursor is invalid.");
  }
  return {
    timestamp: value.timestamp,
    messageIds: [...value.messageIds],
  };
}

function isMessageNotificationCursor(
  value: unknown,
): value is MessageNotificationCursor {
  return (
    isRecord(value) &&
    typeof value.timestamp === "number" &&
    Number.isFinite(value.timestamp) &&
    Array.isArray(value.messageIds) &&
    value.messageIds.every((id) => typeof id === "string")
  );
}
