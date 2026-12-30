import { useSyncExternalStore } from 'react';
import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';
import { isEncounter, type EncounterId } from '../art/encounters';

/** Wiki and Workshop share an origin in Preview and Production. */
const STORAGE_KEY = 'daoyuan_world_map_encounters';

/** v1: the encounters in the order in which they were found, how many of those the reader has seen on the chart, and whether that shows every name. Another release may know more encounters, so any id is kept. */
const dataSchema = z.object({ found: z.array(z.string()), read: z.number().int().nonnegative(), names: z.boolean() });
type Stored = Readonly<z.output<typeof dataSchema>>;
const codec = createSingleVersionEnvelopeCodec<1, Stored>({ schemaVersion: 1, dataSchema });

export type Finds = Readonly<{
  /** In the order in which they were found. */
  found: readonly EncounterId[];
  /** Those found since the chart was last read. */
  fresh: ReadonlySet<EncounterId>;
  names: boolean;
}>;
type Known = Readonly<{ bytes: string | null; stored: Stored; finds: Finds }>;
const knownFrom = (bytes: string | null, stored: Stored): Known => ({
  bytes, stored, finds: { found: stored.found.filter(isEncounter), fresh: new Set(stored.found.slice(stored.read).filter(isEncounter)), names: stored.names },
});

const NOTHING = knownFrom(null, { found: [], read: 0, names: false });

const listeners = new Set<() => void>();
/** What was read or written last, with the bytes for it. */
let known = NOTHING;
/** Whether the page goes on by itself from what it knew: the browser refuses its storage, or holds what this release cannot read, which then stays as it is. */
let alone = false;

function read(): Known {
  if (alone) return known;
  let bytes: string | null;
  try {
    bytes = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    // What is found then lasts as long as the page.
    alone = true;
    return known;
  }
  if (bytes === known.bytes) return known;
  if (bytes === null) return known = NOTHING;
  const decoded = codec.safeDecodeJson(bytes);
  if (decoded.success) known = knownFrom(bytes, decoded.data.data);
  else alone = true;
  return known;
}

/** Changes what is stored just now, so that nothing another tab has found is lost. */
function change(next: (stored: Stored) => Stored) {
  const stored = next(read().stored);
  const bytes = codec.encodeJson(stored);
  if (!alone) {
    try {
      window.localStorage.setItem(STORAGE_KEY, bytes);
    } catch {
      // It is full, or refused.
      alone = true;
    }
  }
  known = knownFrom(bytes, stored);
  for (const listener of [...listeners]) listener();
}

const snapshot = () => read().finds;
function subscribe(listener: () => void) {
  const hear = ({ key }: StorageEvent) => { if (key === null || key === STORAGE_KEY) listener(); };
  listeners.add(listener);
  window.addEventListener('storage', hear);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', hear);
  };
}

/** The encounters found in this browser. */
export const useFinds = (): Finds => useSyncExternalStore(subscribe, snapshot);

/** Keeps a find, and tells whether it is a new one. */
export function keepFind(id: EncounterId): boolean {
  if (read().stored.found.includes(id)) return false;
  change((stored) => ({ ...stored, found: [...stored.found, id] }));
  return true;
}
/** The chart has been read. */
export function readFinds() {
  const { found, read: seen } = read().stored;
  if (seen < found.length) change((stored) => ({ ...stored, read: stored.found.length }));
}
export function showNames(names: boolean) { change((stored) => ({ ...stored, names })); }
