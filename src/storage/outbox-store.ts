import { isC3Message, type C3Message } from "../c3/c3-messages";
import { isRecord } from "../guards";
import { openObjectStoreDatabase } from "./indexed-db";

const databaseVersion = 1;
const objectStoreName = "message-outbox";

export type OutboxMessageStatus =
  | "queued"
  | "sending"
  | "uncertain"
  | "rate-limited"
  | "failed"
  | "accepted";

export interface OutboxMessage {
  id: string;
  senderUsername: string | null;
  recipientUsername: string;
  body: string;
  createdAt: string;
  status: OutboxMessageStatus;
  nextAttemptAt: number | null;
  attemptId: string | null;
  error: string | null;
  acceptedMessage?: C3Message | null;
}

export interface MessageOutbox {
  list(): Promise<OutboxMessage[]>;
  enqueue(message: OutboxMessage): Promise<void>;
  clear(): Promise<void>;
  claim(
    id: string,
    now: number,
    attemptId: string,
  ): Promise<OutboxMessage | null>;
  updateAttempt(message: OutboxMessage): Promise<boolean>;
  remove(id: string): Promise<void>;
  recoverInterrupted(): Promise<OutboxMessage[]>;
}

export interface BrowserOutboxStoreOptions {
  databaseName?: string;
  indexedDB?: IDBFactory;
}

export function createBrowserOutboxStore({
  databaseName = "40c3-messenger-outbox",
  indexedDB = globalThis.indexedDB,
}: BrowserOutboxStoreOptions = {}): MessageOutbox {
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
    async list() {
      const db = await database;
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(objectStoreName, "readonly");
        const request = transaction.objectStore(objectStoreName).getAll();
        let messages: OutboxMessage[] = [];

        request.onsuccess = () => {
          try {
            messages = request.result.map(parseOutboxMessage);
          } catch (error) {
            reject(error);
            transaction.abort();
          }
        };
        request.onerror = () => {
          reject(request.error ?? new Error("Could not read the message outbox."));
        };
        transaction.oncomplete = () => resolve(messages);
        transaction.onerror = () => {
          reject(
            transaction.error ?? new Error("Could not read the message outbox."),
          );
        };
        transaction.onabort = () => {
          reject(
            transaction.error ?? new Error("Could not read the message outbox."),
          );
        };
      });
    },

    async enqueue(message) {
      if (!isOutboxMessage(message)) {
        throw new Error("The queued Message is invalid.");
      }

      const db = await database;
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(objectStoreName, "readwrite");
        transaction.objectStore(objectStoreName).add(message, message.id);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => {
          reject(
            transaction.error ?? new Error("Could not queue the Message."),
          );
        };
        transaction.onabort = () => {
          reject(
            transaction.error ?? new Error("Could not queue the Message."),
          );
        };
      });
    },

    async clear() {
      const db = await database;
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(objectStoreName, "readwrite");
        transaction.objectStore(objectStoreName).clear();
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => {
          reject(
            transaction.error ?? new Error("Could not clear the Message outbox."),
          );
        };
        transaction.onabort = () => {
          reject(
            transaction.error ?? new Error("Could not clear the Message outbox."),
          );
        };
      });
    },

    async claim(id, now, attemptId) {
      const db = await database;
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(objectStoreName, "readwrite");
        const store = transaction.objectStore(objectStoreName);
        const request = store.get(id);
        let claimed: OutboxMessage | null = null;

        request.onsuccess = () => {
          try {
            if (request.result === undefined) return;
            const message = parseOutboxMessage(request.result);
            const eligible =
              message.status === "queued" ||
              (message.status === "rate-limited" &&
                message.nextAttemptAt !== null &&
                message.nextAttemptAt <= now);
            if (!eligible) return;

            claimed = { ...message, status: "sending", attemptId };
            store.put(claimed, id);
          } catch (error) {
            reject(error);
            transaction.abort();
          }
        };
        request.onerror = () => {
          reject(request.error ?? new Error("Could not claim the Message."));
        };
        transaction.oncomplete = () => resolve(claimed);
        transaction.onerror = () => {
          reject(transaction.error ?? new Error("Could not claim the Message."));
        };
        transaction.onabort = () => {
          reject(transaction.error ?? new Error("Could not claim the Message."));
        };
      });
    },

    async updateAttempt(message) {
      if (!isOutboxMessage(message) || !message.attemptId) {
        throw new Error("The Message delivery update is invalid.");
      }

      const db = await database;
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(objectStoreName, "readwrite");
        const store = transaction.objectStore(objectStoreName);
        const request = store.get(message.id);
        let updated = false;

        request.onsuccess = () => {
          try {
            if (request.result === undefined) return;
            const current = parseOutboxMessage(request.result);
            if (current.attemptId !== message.attemptId) return;
            store.put(message, message.id);
            updated = true;
          } catch (error) {
            reject(error);
            transaction.abort();
          }
        };
        request.onerror = () => {
          reject(
            request.error ?? new Error("Could not update Message delivery."),
          );
        };
        transaction.oncomplete = () => resolve(updated);
        transaction.onerror = () => {
          reject(
            transaction.error ?? new Error("Could not update Message delivery."),
          );
        };
        transaction.onabort = () => {
          reject(
            transaction.error ?? new Error("Could not update Message delivery."),
          );
        };
      });
    },

    async remove(id) {
      const db = await database;
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(objectStoreName, "readwrite");
        transaction.objectStore(objectStoreName).delete(id);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => {
          reject(
            transaction.error ?? new Error("Could not remove the Message."),
          );
        };
        transaction.onabort = () => {
          reject(
            transaction.error ?? new Error("Could not remove the Message."),
          );
        };
      });
    },

    async recoverInterrupted() {
      const db = await database;
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(objectStoreName, "readwrite");
        const store = transaction.objectStore(objectStoreName);
        const request = store.getAll();

        request.onsuccess = () => {
          try {
            for (const value of request.result) {
              const message = parseOutboxMessage(value);
              if (message.status === "sending" && message.attemptId) {
                store.put(
                  {
                    ...message,
                    status: "uncertain",
                    error:
                      "Delivery status is uncertain. Check your Messages before trying again.",
                  },
                  message.id,
                );
              }
            }
          } catch (error) {
            reject(error);
            transaction.abort();
          }
        };
        request.onerror = () => {
          reject(
            request.error ?? new Error("Could not recover Message delivery."),
          );
        };
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => {
          reject(
            transaction.error ?? new Error("Could not recover Message delivery."),
          );
        };
        transaction.onabort = () => {
          reject(
            transaction.error ?? new Error("Could not recover Message delivery."),
          );
        };
      });
      return this.list();
    },
  };
}

function parseOutboxMessage(value: unknown): OutboxMessage {
  if (!isOutboxMessage(value)) {
    throw new Error("The saved Message outbox is invalid.");
  }
  return value;
}

function isOutboxMessage(value: unknown): value is OutboxMessage {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    (value.senderUsername === null || typeof value.senderUsername === "string") &&
    typeof value.recipientUsername === "string" &&
    typeof value.body === "string" &&
    typeof value.createdAt === "string" &&
    !Number.isNaN(Date.parse(value.createdAt)) &&
    isOutboxMessageStatus(value.status) &&
    (value.nextAttemptAt === null ||
      (typeof value.nextAttemptAt === "number" &&
        Number.isFinite(value.nextAttemptAt))) &&
    (value.attemptId === null || typeof value.attemptId === "string") &&
    (value.error === null || typeof value.error === "string") &&
    (value.acceptedMessage === undefined ||
      value.acceptedMessage === null ||
      isC3Message(value.acceptedMessage)) &&
    (value.status !== "sending" || value.attemptId !== null) &&
    (value.status !== "accepted" || isC3Message(value.acceptedMessage))
  );
}

function isOutboxMessageStatus(value: unknown): value is OutboxMessageStatus {
  return (
    value === "queued" ||
    value === "sending" ||
    value === "uncertain" ||
    value === "rate-limited" ||
    value === "failed" ||
    value === "accepted"
  );
}
