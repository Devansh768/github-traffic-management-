/* global indexedDB */

(() => {
  const DB_NAME = "tms_lan_db";
  const DB_VERSION = 2;

  const STORES = {
    agencies: "agencies",
    incidents: "incidents",
    notifications: "notifications",
    routeRequests: "routeRequests",
    users: "users",
  };

  function nowIso() {
    return new Date().toISOString();
  }

  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = () => {
        const db = req.result;

        if (!db.objectStoreNames.contains(STORES.agencies)) {
          const s = db.createObjectStore(STORES.agencies, { keyPath: "id", autoIncrement: true });
          s.createIndex("type", "type", { unique: false });
          s.createIndex("createdAt", "createdAt", { unique: false });
        }

        if (!db.objectStoreNames.contains(STORES.incidents)) {
          const s = db.createObjectStore(STORES.incidents, { keyPath: "id", autoIncrement: true });
          s.createIndex("severity", "severity", { unique: false });
          s.createIndex("createdAt", "createdAt", { unique: false });
        }

        if (!db.objectStoreNames.contains(STORES.notifications)) {
          const s = db.createObjectStore(STORES.notifications, { keyPath: "id", autoIncrement: true });
          s.createIndex("createdAt", "createdAt", { unique: false });
          s.createIndex("channel", "channel", { unique: false });
          s.createIndex("toType", "toType", { unique: false });
        }

        if (!db.objectStoreNames.contains(STORES.routeRequests)) {
          const s = db.createObjectStore(STORES.routeRequests, { keyPath: "id", autoIncrement: true });
          s.createIndex("createdAt", "createdAt", { unique: false });
        }

        if (!db.objectStoreNames.contains(STORES.users)) {
          const s = db.createObjectStore(STORES.users, { keyPath: "id", autoIncrement: true });
          s.createIndex("username", "username", { unique: true });
          s.createIndex("createdAt", "createdAt", { unique: false });
        }
      };

      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function txDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  async function put(storeName, value) {
    const db = await openDb();
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).put(value);
    await txDone(tx);
  }

  async function add(storeName, value) {
    const db = await openDb();
    const tx = db.transaction(storeName, "readwrite");
    const req = tx.objectStore(storeName).add(value);
    const id = await new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await txDone(tx);
    return id;
  }

  async function getAll(storeName) {
    const db = await openDb();
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).getAll();
    const res = await new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await txDone(tx);
    return res;
  }

  async function getById(storeName, id) {
    const db = await openDb();
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).get(id);
    const res = await new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    await txDone(tx);
    return res;
  }

  async function getByIndex(storeName, indexName, key) {
    const db = await openDb();
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).index(indexName).get(key);
    const res = await new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    await txDone(tx);
    return res;
  }

  async function del(storeName, id) {
    const db = await openDb();
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).delete(id);
    await txDone(tx);
  }

  async function clear(storeName) {
    const db = await openDb();
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).clear();
    await txDone(tx);
  }

  async function resetAll() {
    await Promise.all(Object.values(STORES).map((s) => clear(s)));
  }

  window.TMS_DB = {
    DB_NAME,
    DB_VERSION,
    STORES,
    nowIso,
    openDb,
    put,
    add,
    getAll,
    getById,
    getByIndex,
    del,
    clear,
    resetAll,
  };
})();

