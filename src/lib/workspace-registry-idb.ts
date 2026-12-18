import type { LocalWorkspaceEntry } from '../shared/workspace.ts';

const DB_NAME = 'kwartako_registry_v1';
const DB_VERSION = 1;
const STORE_NAME = 'meta';
const KEY_WORKSPACES = 'workspaces';
const KEY_ACTIVE_ID = 'activeWorkspaceId';

export interface RegistrySnapshot {
  workspaces: LocalWorkspaceEntry[];
  activeWorkspaceId: string | null;
}

function openRegistryDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbGet<T>(store: IDBObjectStore, key: string): Promise<T | undefined> {
  return new Promise((resolve) => {
    try {
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

export async function readRegistryIdb(): Promise<RegistrySnapshot | null> {
  const db = await openRegistryDb();
  if (!db) return null;
  try {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const [rawWorkspaces, rawActive] = await Promise.all([
      idbGet<unknown>(store, KEY_WORKSPACES),
      idbGet<unknown>(store, KEY_ACTIVE_ID),
    ]);
    db.close();
    const workspaces = Array.isArray(rawWorkspaces)
      ? (rawWorkspaces.filter(
          (item): item is LocalWorkspaceEntry =>
            Boolean(item) &&
            typeof item === 'object' &&
            typeof (item as LocalWorkspaceEntry).workspaceId === 'string' &&
            typeof (item as LocalWorkspaceEntry).displayName === 'string'
        ) as LocalWorkspaceEntry[])
      : [];
    const activeWorkspaceId = typeof rawActive === 'string' && rawActive.length > 0 ? rawActive : null;
    if (workspaces.length === 0 && !activeWorkspaceId) return null;
    return { workspaces, activeWorkspaceId };
  } catch {
    try {
      db.close();
    } catch {
      // ignore close errors
    }
    return null;
  }
}

export async function writeRegistryIdb(
  workspaces: LocalWorkspaceEntry[],
  activeWorkspaceId: string | null
): Promise<void> {
  const db = await openRegistryDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(workspaces, KEY_WORKSPACES);
      if (activeWorkspaceId) {
        store.put(activeWorkspaceId, KEY_ACTIVE_ID);
      } else {
        store.delete(KEY_ACTIVE_ID);
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      try {
        db.close();
      } catch {
        // ignore
      }
      resolve();
    }
  });
}
