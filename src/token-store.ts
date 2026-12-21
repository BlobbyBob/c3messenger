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

  const database = openDatabase(indexedDB, databaseName);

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

function openDatabase(factory: IDBFactory, name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(name, databaseVersion);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(objectStoreName)) {
        db.createObjectStore(objectStoreName);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => {
      reject(request.error ?? new Error("Could not open token storage."));
    };
  });
}
