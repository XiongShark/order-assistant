import { createOrder, menu, newDraft, updateOrder } from "./orders.js";

const DATABASE = `order-assistant:${new URL("./", import.meta.url).pathname}`;
let connection;

export class StaleStateError extends Error {}

function openDatabase() {
  if (connection) return connection;

  connection = new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      const orders = database.createObjectStore("orders", { keyPath: "number" });
      orders.createIndex("draftId", "draftId", { unique: true });
      const register = database.createObjectStore("register");
      register.add({ nextNumber: 1, draft: newDraft() }, "counter");
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => {
        database.close();
        connection = undefined;
      };
      resolve(database);
    };
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    connection = undefined;
    throw error;
  });

  return connection;
}

function resultOf(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function runTransaction(storeNames, mode, work) {
  const database = await openDatabase();
  const transaction = database.transaction(storeNames, mode);
  const committed = new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error ?? new Error("Transaction cancelled"));
  });
  try {
    const result = await work(transaction);
    await committed;
    return result;
  } catch (error) {
    try {
      transaction.abort();
    } catch {
      // The browser may already have aborted the transaction.
    }
    await committed.catch(() => {});
    throw error;
  }
}

export function loadCounter() {
  return runTransaction(["register", "orders"], "readonly", async (transaction) => {
    const [register, orders] = await Promise.all([
      resultOf(transaction.objectStore("register").get("counter")),
      resultOf(transaction.objectStore("orders").getAll()),
    ]);
    return { draft: register.draft, orders, catalog: register.catalog ?? menu };
  });
}

export function editDraft(draftId, edit) {
  return runTransaction(["register"], "readwrite", async (transaction) => {
    const store = transaction.objectStore("register");
    const register = await resultOf(store.get("counter"));
    if (register.draft.id !== draftId) throw new StaleStateError();
    edit(register.draft, register.catalog ?? menu);
    await resultOf(store.put(register, "counter"));
    return register.draft;
  });
}

export function editCatalog(edit) {
  return runTransaction(["register"], "readwrite", async (transaction) => {
    const store = transaction.objectStore("register");
    const register = await resultOf(store.get("counter"));
    const catalog = register.catalog ?? menu.map((item) => ({ ...item }));
    edit(catalog);
    register.catalog = catalog;
    await resultOf(store.put(register, "counter"));
    return catalog;
  });
}

export function saveDraft(draftId) {
  return runTransaction(["register", "orders"], "readwrite", async (transaction) => {
    const orders = transaction.objectStore("orders");
    const store = transaction.objectStore("register");
    const register = await resultOf(store.get("counter"));
    const existing = await resultOf(orders.index("draftId").get(draftId));
    if (existing) return { order: existing, draft: register.draft };
    if (register.draft.id !== draftId || register.draft.lines.length === 0) throw new StaleStateError();

    const order = createOrder(register.draft, register.nextNumber);
    register.nextNumber += 1;
    register.draft = newDraft();
    await resultOf(orders.add(order));
    await resultOf(store.put(register, "counter"));
    return { order, draft: register.draft };
  });
}

export function writeProgress(number, revision, action) {
  return runTransaction(["orders"], "readwrite", async (transaction) => {
    const orders = transaction.objectStore("orders");
    const order = await resultOf(orders.get(number));
    if (!order || order.revision !== revision || !updateOrder(order, action)) throw new StaleStateError();
    await resultOf(orders.put(order));
    return order;
  });
}
