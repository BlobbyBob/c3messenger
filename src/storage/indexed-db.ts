export function openObjectStoreDatabase(
  factory: IDBFactory,
  name: string,
  version: number,
  objectStoreName: string,
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(name, version);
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
      reject(
        request.error ??
          new Error(`Could not open the ${objectStoreName} database.`),
      );
    };
  });
}
