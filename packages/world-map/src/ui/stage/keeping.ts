import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';
import { WONDER_IDS, type WonderId } from '../art/wonders';

/** Where a browser remembers what its reader has done to the map. */
export const MAP_STORAGE_KEY = 'daoyuan_world_map';
/** The wonders that a reader has woken, by their ids. Whose land lies changed follows from that (`changedOf` in `life/wonders.ts`). */
const codec = createSingleVersionEnvelopeCodec({ schemaVersion: 1, dataSchema: z.object({ woken: z.array(z.string()) }) });

/** The ids that are written down in this browser. What cannot be read counts as never written. */
function kept(): readonly string[] {
  try {
    const stored = window.localStorage.getItem(MAP_STORAGE_KEY);
    const result = stored === null ? undefined : codec.safeDecodeJson(stored);
    return result?.success ? result.data.data.woken : [];
  } catch {
    // In a browser that keeps nothing every visit is the first.
    return [];
  }
}

/** The wonders that have been woken in this browser. */
export function keptWoken(): readonly WonderId[] {
  const ids = kept();
  return WONDER_IDS.filter((id) => ids.includes(id));
}

/** Remembers that a wonder has been woken, and leaves alone what this map does not know. */
export function keepWoken(id: WonderId): void {
  try {
    window.localStorage.setItem(MAP_STORAGE_KEY, codec.encodeJson({ woken: [...new Set([...kept(), id])] }));
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- It is then remembered only as long as this map is open, which is all that a browser without storage can offer.
  } catch {}
}
