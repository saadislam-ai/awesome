import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';
import { MemoryFiles } from './memory';
import { createSqlJsDb } from './sqljs';
import type { Platform } from './types';

const IDB_NAME = 'manuscriptforge-preview';
const IDB_STORE = 'kv';

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(IDB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(IDB_STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function idbGet(key: string): Promise<Uint8Array | undefined> {
  const idb = await openIdb();
  return new Promise((resolve, reject) => {
    const request = idb.transaction(IDB_STORE).objectStore(IDB_STORE).get(key);
    request.onsuccess = () => resolve(request.result as Uint8Array | undefined);
    request.onerror = () => reject(request.error);
  });
}

async function idbSet(key: string, value: Uint8Array): Promise<void> {
  const idb = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Runs the app in an ordinary browser, for development and automated UI
 * tests. The library lives in the browser's own storage, and original files
 * are kept in memory only. The installed desktop app never uses this.
 */
const previewKeys = new Map<string, string>();

export async function createBrowserPlatform(): Promise<Platform> {
  const SQL = await initSqlJs({ locateFile: () => wasmUrl });
  let saved: Uint8Array | undefined;
  try {
    saved = await idbGet('library');
  } catch {
    saved = undefined;
  }
  const database = saved ? new SQL.Database(saved) : new SQL.Database();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const persist = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void idbSet('library', database.export()).catch(() => undefined), 400);
  };
  return {
    info: { kind: 'browser', dataDir: 'Browser storage (preview mode)', version: '0.1.0', os: 'browser', selftest: false },
    db: createSqlJsDb(database, persist),
    files: new MemoryFiles(),
    backupNow: async () => null,
    backupIfDue: async () => null,
    listBackups: async () => [],
    finishSelftest: async () => undefined,
    ai: null,
    // The browser preview has no keychain: a key lives in memory until the page is closed, and only
    // OpenAI-compatible servers can be reached. Claude needs the desktop app, where the key is kept safely.
    cloud: {
      keychain: false,
      setKey: async (account, key) => void previewKeys.set(account, key.trim()),
      hasKey: async (account) => previewKeys.has(account),
      deleteKey: async (account) => void previewKeys.delete(account),
      transport: async (payload, onData, signal) => {
        const key = previewKeys.get(payload.account);
        if (!key) throw new Error('cloud-no-key');
        if (payload.kind !== 'openai') throw new Error('cloud-status:400:Claude is available in the desktop app, where the key is kept in the keychain of this computer.');
        const base = payload.baseUrl.trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
        let response: Response;
        try {
          response = await fetch(`${base.endsWith('/v1') ? base : `${base}/v1`}/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: payload.body, signal });
        } catch (e) {
          if ((e as { name?: string })?.name === 'AbortError') throw e;
          throw new Error('cloud-unreachable');
        }
        if (!response.ok || !response.body) throw new Error(`cloud-status:${response.status}:${(await response.text().catch(() => '')).slice(0, 600)}`);
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          onData(decoder.decode(value, { stream: true }));
        }
      },
    },
    keepAwake: async () => false,
    saveFile: async (defaultName, _extension, bytes) => {
      // A browser saves through a download.
      const url = URL.createObjectURL(new Blob([bytes.slice().buffer]));
      const link = document.createElement('a');
      link.href = url;
      link.download = defaultName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      return defaultName;
    },
    onBeforeClose: (handler) => {
      const listener = () => void handler();
      window.addEventListener('beforeunload', listener);
      return () => window.removeEventListener('beforeunload', listener);
    },
  };
}
