/**
 * The pending items' storage: IndexedDB where available (it survives a closed browser),
 * memory otherwise (tests, private windows that refuse IndexedDB).
 */
export interface OutboxStore<T extends { clientRef: string }> {
  all(): Promise<T[]>;
  put(item: T): Promise<void>;
  delete(clientRef: string): Promise<void>;
}

const DB_NAME = 'buildflow-offline';
const STORE = 'outbox';

export function openOutboxStore<T extends { clientRef: string }>(): OutboxStore<T> {
  if (typeof indexedDB === 'undefined') return memoryStore<T>();
  const db = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'clientRef' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const run = <R>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<R>) =>
    db.then(
      (d) =>
        new Promise<R>((resolve, reject) => {
          const req = op(d.transaction(STORE, mode).objectStore(STORE));
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        }),
    );
  const fallback = memoryStore<T>();
  // A browser that refuses IndexedDB still gets a working (if forgetful) outbox.
  const guard = <R>(p: Promise<R>, alt: () => Promise<R>) => p.catch(() => alt());
  return {
    all: () =>
      guard(
        run('readonly', (s) => s.getAll() as IDBRequest<T[]>),
        fallback.all,
      ),
    put: (item) =>
      guard(
        run('readwrite', (s) => s.put(item)).then(() => undefined),
        () => fallback.put(item),
      ),
    delete: (ref) =>
      guard(
        run('readwrite', (s) => s.delete(ref)).then(() => undefined),
        () => fallback.delete(ref),
      ),
  };
}

export function memoryStore<T extends { clientRef: string }>(): OutboxStore<T> {
  const items = new Map<string, T>();
  return {
    all: async () => [...items.values()],
    put: async (item) => void items.set(item.clientRef, item),
    delete: async (ref) => void items.delete(ref),
  };
}
