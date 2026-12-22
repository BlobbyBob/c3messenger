import { isRecord } from "../guards";
import { openObjectStoreDatabase } from "./indexed-db";

const databaseVersion = 1;
const objectStoreName = "drafts";
const draftKey = "composer";

export interface MessageDraft {
  recipient: string;
  body: string;
}

export interface DraftStore {
  load(): Promise<MessageDraft>;
  save(draft: MessageDraft): Promise<void>;
  clear(): Promise<void>;
}

export interface BrowserDraftStoreOptions {
  databaseName?: string;
  indexedDB?: IDBFactory;
}

export function createBrowserDraftStore({
  databaseName = "40c3-messenger-drafts",
  indexedDB = globalThis.indexedDB,
}: BrowserDraftStoreOptions = {}): DraftStore {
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
        const request = transaction.objectStore(objectStoreName).get(draftKey);
        let value: unknown;

        request.onsuccess = () => {
          value = request.result;
        };
        request.onerror = () => {
          reject(request.error ?? new Error("Could not read the Message draft."));
        };
        transaction.oncomplete = () => {
          try {
            resolve(value === undefined ? emptyDraft() : parseDraft(value));
          } catch (error) {
            reject(error);
          }
        };
        transaction.onerror = () => {
          reject(transaction.error ?? new Error("Could not read the Message draft."));
        };
        transaction.onabort = () => {
          reject(transaction.error ?? new Error("Could not read the Message draft."));
        };
      });
    },

    async save(draft) {
      const db = await database;
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(objectStoreName, "readwrite");
        transaction.objectStore(objectStoreName).put(parseDraft(draft), draftKey);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => {
          reject(transaction.error ?? new Error("Could not save the Message draft."));
        };
        transaction.onabort = () => {
          reject(transaction.error ?? new Error("Could not save the Message draft."));
        };
      });
    },

    async clear() {
      const db = await database;
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(objectStoreName, "readwrite");
        transaction.objectStore(objectStoreName).delete(draftKey);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => {
          reject(transaction.error ?? new Error("Could not clear the Message draft."));
        };
        transaction.onabort = () => {
          reject(transaction.error ?? new Error("Could not clear the Message draft."));
        };
      });
    },
  };
}

function emptyDraft(): MessageDraft {
  return { recipient: "", body: "" };
}

function parseDraft(value: unknown): MessageDraft {
  if (
    !isRecord(value) ||
    typeof value.recipient !== "string" ||
    typeof value.body !== "string"
  ) {
    throw new Error("The saved Message draft is invalid.");
  }
  return {
    recipient: value.recipient,
    body: value.body,
  };
}
