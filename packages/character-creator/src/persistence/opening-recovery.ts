import { decodeStoredOpening, isStorageQuotaError, OpeningStorageError } from './chat-draft';
import { openingRecoveryCodec } from './contracts';

const databaseName = 'daoyuan-opening';
const storeName = 'recovery';
const UNREADABLE = Symbol('unreadable');

function openDatabase(window: Window): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => { request.result.createObjectStore(storeName); };
    request.onerror = () => reject(request.error ?? new Error('Opening recovery database could not be opened.'));
    request.onblocked = () => {
      request.onsuccess = () => request.result.close();
      reject(new Error('Opening recovery database upgrade blocked.'));
    };
    request.onsuccess = () => resolve(request.result);
  });
}

/** One committed checkpoint per chat, using the Tavern owner's storage. */
export function createOpeningRecoveryStore(window: Window, key: string) {
  let observed: unknown = UNREADABLE;
  let rawBytes: string | null = null;

  async function access(next?: string | null): Promise<unknown> {
    const database = await openDatabase(window);
    try {
      return await new Promise((resolve, reject) => {
        const transaction = database.transaction(storeName, next === undefined ? 'readonly' : 'readwrite');
        const store = transaction.objectStore(storeName);
        const request = store.get(key);
        let failure: OpeningStorageError | undefined;
        transaction.onabort = () => reject(failure ?? transaction.error ?? new Error('Opening recovery transaction aborted.'));
        transaction.oncomplete = () => resolve(request.result);
        if (next === undefined) return;
        request.onsuccess = () => {
          try {
            if (request.result !== observed) {
              throw new OpeningStorageError('conflict', 'Another window changed the draft. Reload to continue.');
            }
            if (next === null) store.delete(key);
            else if (next !== observed) store.put(next, key);
          } catch (error) {
            failure = recoveryWriteError(error);
            transaction.abort();
          }
        };
      });
    } finally { database.close(); }
  }

  async function write(raw: string | null): Promise<void> {
    try {
      await access(raw);
      observed = raw ?? undefined;
      rawBytes = raw;
    } catch (error) {
      throw recoveryWriteError(error);
    }
  }

  return {
    async load() {
      rawBytes = null;
      observed = UNREADABLE;
      let loaded: unknown;
      try { loaded = await access(); }
      catch (error) {
        throw new OpeningStorageError('unavailable', 'Could not read opening recovery in this browser. Reload and retry.', { cause: error });
      }
      rawBytes = typeof loaded === 'string' ? loaded : null;
      const record = loaded === undefined ? null : decodeStoredOpening(openingRecoveryCodec, loaded, {
        corrupt: 'The opening recovery record is damaged. Its original content is preserved. Export a backup and report it.',
        future: 'The pending opening could not be verified. Preserve its original content and update the creator.',
      });
      observed = loaded;
      return record;
    },
    raw: () => rawBytes,
    save: (value: Parameters<typeof openingRecoveryCodec.encode>[0]) => write(openingRecoveryCodec.encodeJson(value)),
    clear: () => write(null),
  };
}

function recoveryWriteError(error: unknown): OpeningStorageError {
  if (error instanceof OpeningStorageError) return error;
  const quota = isStorageQuotaError(error);
  return new OpeningStorageError(quota ? 'quota' : 'unavailable',
    'Could not save opening recovery in this browser. Free some storage and retry.', { cause: error });
}
