import { OpeningStorageError } from './chat-draft';
import { openingRecoveryCodec } from './contracts';

const databaseName = 'daoyuan-opening';
const storeName = 'recovery';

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
  let observed: unknown;

  async function access(change?: { raw: string | null }): Promise<unknown> {
    const database = await openDatabase(window);
    try {
      return await new Promise((resolve, reject) => {
        const transaction = database.transaction(storeName, change ? 'readwrite' : 'readonly');
        const store = transaction.objectStore(storeName);
        const request = store.get(key);
        let failure: OpeningStorageError | undefined;
        transaction.onabort = () => reject(failure ?? transaction.error ?? new Error('Opening recovery transaction aborted.'));
        transaction.oncomplete = () => resolve(change ? change.raw : request.result);
        if (!change) return;
        request.onsuccess = () => {
          try {
            if (request.result !== observed) {
              throw new OpeningStorageError('conflict', 'Another window changed the draft. Reload to continue.');
            }
            if (change.raw === null) store.delete(key);
            else if (change.raw !== observed) store.put(change.raw, key);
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
      await access({ raw });
      observed = raw ?? undefined;
    } catch (error) {
      throw recoveryWriteError(error);
    }
  }

  return {
    async load() {
      try {
        observed = await access();
        if (observed === undefined) return null;
        if (typeof observed !== 'string') throw new Error('Opening recovery record is not JSON text.');
        return openingRecoveryCodec.decodeJson(observed).data;
      } catch (error) {
        throw new OpeningStorageError('unavailable', 'Could not read opening recovery in this browser. Reload and retry.', { cause: error });
      }
    },
    raw: () => typeof observed === 'string' ? observed : null,
    save: (value: Parameters<typeof openingRecoveryCodec.encode>[0]) => write(openingRecoveryCodec.encodeJson(value)),
    clear: () => write(null),
  };
}

function recoveryWriteError(error: unknown): OpeningStorageError {
  if (error instanceof OpeningStorageError) return error;
  const quota = typeof error === 'object' && error !== null && 'name' in error && error.name === 'QuotaExceededError';
  return new OpeningStorageError(quota ? 'quota' : 'unavailable',
    'Could not save opening recovery in this browser. Free some storage and retry.', { cause: error });
}
