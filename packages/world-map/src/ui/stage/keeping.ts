import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';
import type { Land } from '../art/deer';

/** Where a browser remembers what its reader has done to the map. */
export const MAP_STORAGE_KEY = 'daoyuan_world_map';
/** The wonders whose land has changed for good, by their ids. */
const codec = createSingleVersionEnvelopeCodec({ schemaVersion: 1, dataSchema: z.object({ changed: z.array(z.string()) }) });

/** The wonders that have changed their land in this browser. What cannot be read counts as never written. */
function changed(): readonly string[] {
  try {
    const stored = window.localStorage.getItem(MAP_STORAGE_KEY);
    const result = stored === null ? undefined : codec.safeDecodeJson(stored);
    return result?.success ? result.data.data.changed : [];
  } catch {
    // A browser that keeps nothing shows the land untouched on every visit.
    return [];
  }
}

/** How the land over the beast lies in this browser. */
export const keptLand = (): Land => (changed().includes('deer') ? 'changed' : 'untouched');

/** Remembers that the beast has changed its land. */
export function keepChanged(): void {
  try {
    window.localStorage.setItem(MAP_STORAGE_KEY, codec.encodeJson({ changed: [...new Set([...changed(), 'deer'])] }));
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- The land then stays changed only as long as this page is open, which is all that a browser without storage can offer.
  } catch {}
}
