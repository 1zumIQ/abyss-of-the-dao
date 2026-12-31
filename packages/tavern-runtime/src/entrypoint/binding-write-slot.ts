import * as Effect from 'effect/Effect';
import * as z from 'zod';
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

/**
 * One transaction on the reservation. A failed `update`, a mutation conflict
 * included, aborts it and is its failure. IndexedDB cannot cancel a
 * transaction it has queued, so interruption only stops waiting for it.
 */
function access(database: IDBDatabase, update?: (state: BindingState) => BindingState): Effect.Effect<BindingState, Error> {
  return Effect.callback<BindingState, Error>((resume) => {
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
    transaction.oncomplete = () => { resume(Effect.succeed(state)); };
    transaction.onabort = () => {
      resume(Effect.fail(failure ?? transaction.error ?? new Error('Binding write transaction aborted')));
    };
  });
}

function openReservations(factory: IDBFactory): Effect.Effect<IDBDatabase, Error> {
  return Effect.callback<IDBDatabase, Error>((resume) => {
    const request = factory.open('daoyuan-workshop-binding-writes', 1);
    request.onupgradeneeded = () => { request.result.createObjectStore('writes'); };
    request.onsuccess = () => { resume(Effect.succeed(request.result)); };
    request.onerror = () => { resume(Effect.fail(request.error ?? new Error('Binding write storage is unavailable'))); };
    request.onblocked = () => {
      request.onsuccess = () => request.result.close();
      resume(Effect.fail(new Error('Binding write storage upgrade blocked')));
    };
  });
}

export type BindingWriteSlot = Readonly<{
  close(): void;
  pending: BindingState['pending'];
  claim(target: z.infer<typeof pendingBinding>, readback?: string): Effect.Effect<BindingState, Error>;
  /** Clears this slot's claim, unless a newer write replaced it, and closes the slot. */
  release: Effect.Effect<void, Error>;
}>;

/** Optimistic preparation leaves no reservation if the page closes during a read. */
export const prepareBindingWrite = Effect.fn('tavern.binding-write-slot')(function* (factory: IDBFactory) {
  const db = yield* openReservations(factory);
  const before = yield* access(db).pipe(Effect.onError(() => Effect.sync(() => { db.close(); })));
  const slot: BindingWriteSlot = {
    close: () => db.close(),
    pending: before.pending,
    claim: (target, readback) => access(db, current => {
      // Only a fresh settings read that proves the previous write landed can
      // replace an unacknowledged claim. A newer generation invalidates that read.
      if (current.generation !== before.generation) {
        throwMutationConflict('Another Workshop tab changed the binding write', {
          origin: 'write-claim-superseded', checkpoint: 'binding-claim',
        });
      }
      if (before.pending && before.pending.digest !== readback) {
        throwMutationConflict('An earlier Workshop binding write is unconfirmed', {
          origin: 'write-claim-unconfirmed', checkpoint: 'binding-claim',
        });
      }
      return { generation: before.generation + 1, pending: target };
    }),
    release: access(db, state => state.generation === before.generation + 1
      ? { generation: state.generation, pending: false } : state).pipe(
      Effect.asVoid,
      Effect.ensuring(Effect.sync(() => { db.close(); })),
    ),
  };
  return slot;
});
