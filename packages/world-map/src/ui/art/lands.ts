import type { EncounterId } from './encounters';
import type { Land } from './ground';

// These are the only encounters with replacement land.
export const CHANGING = ['deer', 'army', 'explosion'] as const satisfies readonly EncounterId[];
export type ChangeId = typeof CHANGING[number];
export type Changed = ReadonlySet<ChangeId>;
export const changesLand = (id: string): id is ChangeId => CHANGING.some((one) => one === id);

const sets = new Map<string, Changed>();
/** The set of these wonders. There is only one of each, so that what was worked out for it once can be found by it. */
export function changedBy(ids: Iterable<ChangeId>): Changed {
  const own = [...new Set(ids)].sort();
  const key = own.join(' ');
  const known = sets.get(key);
  if (known) return known;
  const added = new Set(own);
  sets.set(key, added);
  return added;
}
export const landOf = (changed: ReadonlySet<EncounterId>, id: EncounterId): Land => (changed.has(id) ? 'changed' : 'untouched');
export const landAfter = (changed: Changed, id: EncounterId): Changed => changesLand(id) && !changed.has(id) ? changedBy([...changed, id]) : changed;

/** Works something out once for every such set that a reader comes to. */
export function onceForAll<Value>(work: (changed: Changed) => Value): (changed: Changed) => Value {
  const done = new Map<Changed, Value>();
  return (changed) => {
    const known = done.get(changed);
    if (known !== undefined) return known;
    const value = work(changed);
    done.set(changed, value);
    return value;
  };
}

/** How a picture of times says when a spot of the land changes in a scene, of 255: by how much of that has gone by then, up to `last`; then `itself` where nothing is new but the wonder itself, and `never`. */
export const TIMES = { last: 250, itself: 252, never: 255 } as const;
