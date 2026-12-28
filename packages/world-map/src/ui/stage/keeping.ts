import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';
import { changedBy, type Changed } from '../art/lands';
import { ENCOUNTER_IDS, type EncounterId } from '../art/encounters';

/** Where a browser remembers what its reader has done to the map. */
export const MAP_STORAGE_KEY = 'daoyuan_world_map';
/** The wonders whose land has changed for good, by their ids. */
const codec = createSingleVersionEnvelopeCodec({ schemaVersion: 1, dataSchema: z.object({ changed: z.array(z.string()) }) });

/** The ids that are written down in this browser. What cannot be read counts as never written. */
function kept(): readonly string[] {
  try {
    const stored = window.localStorage.getItem(MAP_STORAGE_KEY);
    const result = stored === null ? undefined : codec.safeDecodeJson(stored);
    return result?.success ? result.data.data.changed : [];
  } catch {
    // A browser that keeps nothing shows the land untouched on every visit.
    return [];
  }
}

/** The wonders that have changed their land in this browser. */
export function keptChanged(): Changed {
  const ids = kept();
  return changedBy(ENCOUNTER_IDS.filter((id) => ids.includes(id)));
}

/** Remembers that a wonder has changed its land, and leaves alone what this map does not know. */
export function keepChanged(id: EncounterId): void {
  try {
    window.localStorage.setItem(MAP_STORAGE_KEY, codec.encodeJson({ changed: [...new Set([...kept(), id])] }));
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- The land then stays changed only as long as this page is open, which is all that a browser without storage can offer.
  } catch {}
}
