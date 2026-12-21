import { openObjectStoreDatabase } from "./indexed-db";

const databaseVersion = 1;
const objectStoreName = "credentials";
const tokenKey = "api-token";

export interface TokenStore {
  getToken(): Promise<string | null>;
  saveToken(token: string): Promise<void>;
}

export interface BrowserTokenStoreOptions {
  databaseName?: string;
  indexedDB?: IDBFactory;
}

export function createBrowserTokenStore({
  databaseName = "40c3-messenger",
  indexedDB = globalThis.indexedDB,
}: BrowserTokenStoreOptions = {}): TokenStore {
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
    async getToken() {
      const db = await database;
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(objectStoreName, "readonly");
        const request = transaction.objectStore(objectStoreName).get(tokenKey);
        let value: unknown;

        request.onsuccess = () => {
          value = request.result;
        };
        request.onerror = () => {
          reject(request.error ?? new Error("Could not read the API token."));
        };
        transaction.oncomplete = () => {
          if (value === undefined || value === null) {
            resolve(null);
          } else if (typeof value === "string") {
            resolve(value);
          } else {
            reject(new Error("The stored API token is invalid."));
          }
        };
        transaction.onerror = () => {
          reject(transaction.error ?? new Error("Could not read the API token."));
        };
        transaction.onabort = () => {
          reject(transaction.error ?? new Error("Could not read the API token."));
        };
      });
    },

    async saveToken(token) {
      const db = await database;
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(objectStoreName, "readwrite");
        transaction.objectStore(objectStoreName).put(token, tokenKey);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => {
          reject(transaction.error ?? new Error("Could not save the API token."));
        };
        transaction.onabort = () => {
          reject(transaction.error ?? new Error("Could not save the API token."));
        };
      });
    },
  };
}
