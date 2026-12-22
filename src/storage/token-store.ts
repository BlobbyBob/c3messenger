import { openObjectStoreDatabase } from "./indexed-db";
import type { C3AuthResult } from "../c3/c3-auth";
import { isRecord } from "../guards";

const databaseVersion = 1;
const objectStoreName = "credentials";
const tokenKey = "api-token";
const authResultKey = "last-known-auth-result";

export interface TokenStore {
  getToken(): Promise<string | null>;
  saveToken(token: string): Promise<void>;
  getAuthResult(token: string): Promise<C3AuthResult | null>;
  saveAuthResult(token: string, result: C3AuthResult): Promise<void>;
  clear(): Promise<void>;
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

    async getAuthResult(token) {
      const db = await database;
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(objectStoreName, "readonly");
        const store = transaction.objectStore(objectStoreName);
        const tokenRequest = store.get(tokenKey);
        const authResultRequest = store.get(authResultKey);
        let storedToken: unknown;
        let value: unknown;

        tokenRequest.onsuccess = () => {
          storedToken = tokenRequest.result;
        };
        authResultRequest.onsuccess = () => {
          value = authResultRequest.result;
        };
        tokenRequest.onerror = () => {
          reject(
            tokenRequest.error ??
              new Error("Could not read saved account access."),
          );
        };
        authResultRequest.onerror = () => {
          reject(
            authResultRequest.error ??
              new Error("Could not read saved account access."),
          );
        };
        transaction.oncomplete = () => {
          if (storedToken !== token || value === undefined || value === null) {
            resolve(null);
          } else if (isC3AuthResult(value)) {
            resolve(value);
          } else {
            reject(new Error("The saved account access is invalid."));
          }
        };
        transaction.onerror = () => {
          reject(
            transaction.error ?? new Error("Could not read saved account access."),
          );
        };
        transaction.onabort = () => {
          reject(
            transaction.error ?? new Error("Could not read saved account access."),
          );
        };
      });
    },

    async saveAuthResult(token, result) {
      if (!isC3AuthResult(result)) {
        throw new Error("The account access result is invalid.");
      }

      const db = await database;
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(objectStoreName, "readwrite");
        const store = transaction.objectStore(objectStoreName);
        const request = store.get(tokenKey);
        request.onsuccess = () => {
          if (request.result !== token) {
            reject(
              new Error("Saved account access does not match the stored API token."),
            );
            transaction.abort();
            return;
          }
          store.put(result, authResultKey);
        };
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => {
          reject(
            transaction.error ?? new Error("Could not save account access."),
          );
        };
        transaction.onabort = () => {
          reject(
            transaction.error ?? new Error("Could not save account access."),
          );
        };
      });
    },

    async saveToken(token) {
      const db = await database;
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(objectStoreName, "readwrite");
        const store = transaction.objectStore(objectStoreName);
        const request = store.get(tokenKey);
        request.onsuccess = () => {
          if (request.result !== token) {
            store.delete(authResultKey);
          }
          store.put(token, tokenKey);
        };
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => {
          reject(transaction.error ?? new Error("Could not save the API token."));
        };
        transaction.onabort = () => {
          reject(transaction.error ?? new Error("Could not save the API token."));
        };
      });
    },

    async clear() {
      const db = await database;
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(objectStoreName, "readwrite");
        const store = transaction.objectStore(objectStoreName);
        store.delete(tokenKey);
        store.delete(authResultKey);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => {
          reject(transaction.error ?? new Error("Could not clear the API token."));
        };
        transaction.onabort = () => {
          reject(transaction.error ?? new Error("Could not clear the API token."));
        };
      });
    },
  };
}

function isC3AuthResult(value: unknown): value is C3AuthResult {
  return (
    isRecord(value) &&
    (value.username === null || typeof value.username === "string") &&
    typeof value.canReadMessages === "boolean" &&
    typeof value.canSend === "boolean"
  );
}
