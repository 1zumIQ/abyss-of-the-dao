import { z } from 'zod';
import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { workshopTavernCharacterIdSchema } from '../domain/durable-state';
import { throwMutationConflict } from '../host-operations/errors';

// IndexedDB transactions are origin-wide, including on non-secure LAN origins.
// A generation changes even if a competing write finishes during our settings GET.
const pendingBinding = z.object({ characterId: workshopTavernCharacterIdSchema, digest: z.string().regex(/^[a-f0-9]{64}$/u) });
const bindingState = z.object({
  generation: z.number().int().nonnegative(),
  pending: z.union([z.literal(false), pendingBinding]),
});
type BindingState = z.infer<typeof bindingState>;
const bindingCodec = createSingleVersionEnvelopeCodec({ schemaVersion: 1, dataSchema: bindingState });

function access(database: IDBDatabase, update?: (state: BindingState) => BindingState): Promise<BindingState> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('writes', update ? 'readwrite' : 'readonly');
    const store = transaction.objectStore('writes');
    const read = store.get('settings');
    let state: BindingState;
    let failure: Error | undefined;
    read.onsuccess = () => {
      try {
        state = read.result === undefined ? { generation: 0, pending: false } : bindingCodec.decode(read.result).data;
        if (!update) return;
        state = update(state);
        store.put(bindingCodec.encode(state), 'settings');
      } catch (error) {
        failure = error instanceof Error ? error : new Error('Binding write reservation failed', { cause: error });
        transaction.abort();
      }
    };
    transaction.oncomplete = () => resolve(state);
    transaction.onabort = () => reject(failure ?? transaction.error ?? new Error('Binding write transaction aborted'));
  });
}

/** Optimistic preparation leaves no reservation if the page closes during a read. */
export async function prepareBindingWrite(factory: IDBFactory) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = factory.open('daoyuan-workshop-binding-writes', 1);
    request.onupgradeneeded = () => { request.result.createObjectStore('writes'); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Binding write storage is unavailable'));
    request.onblocked = () => {
      request.onsuccess = () => request.result.close();
      reject(new Error('Binding write storage upgrade blocked'));
    };
  });
  try {
    const before = await access(db);
    return {
      close: () => db.close(),
      pending: before.pending,
      claim: (target: z.infer<typeof pendingBinding>, readback?: string) => access(db, current => {
        // Only a fresh settings read that proves the previous write landed can
        // replace an unacknowledged claim. A newer generation invalidates that read.
        if (current.generation !== before.generation || (before.pending && before.pending.digest !== readback)) {
          throwMutationConflict('Another Workshop tab changed the binding write');
        }
        return { generation: before.generation + 1, pending: target };
      }),
      async release() {
        try {
          await access(db, state => state.generation === before.generation + 1
            ? { generation: state.generation, pending: false } : state);
        } finally { db.close(); }
      },
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
