import type { EncounterId } from './encounters';
import type { Land } from './ground';

/** The wonders that have changed their land for good. */
export type Changed = ReadonlySet<EncounterId>;

const sets = new Map<string, Changed>();
/** The set of these wonders. There is only one of each, so that what was worked out for it once can be found by it. */
export function changedBy(ids: Iterable<EncounterId>): Changed {
  const own = [...new Set(ids)].sort();
  const key = own.join(' ');
  const there = sets.get(key) ?? new Set(own);
  sets.set(key, there);
  return there;
}
export const landOf = (changed: Changed, id: EncounterId): Land => (changed.has(id) ? 'changed' : 'untouched');

/** Works something out once for every such set that a reader comes to. */
export function onceForAll<Value>(work: (changed: Changed) => Value): (changed: Changed) => Value {
  const done = new Map<Changed, Value>();
  return (changed) => {
    const value = done.get(changed) ?? work(changed);
    done.set(changed, value);
    return value;
  };
}

/** How a picture of times says when a spot of the land changes in a scene, of 255: by how much of that has gone by then, up to `last`; then `itself` where nothing is new but the wonder itself, and `never`. */
export const TIMES = { last: 250, itself: 252, never: 255 } as const;
