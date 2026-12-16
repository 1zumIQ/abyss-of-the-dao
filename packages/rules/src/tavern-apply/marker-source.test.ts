import { describe, expect, it } from 'vitest';

import { indexWorkshopTavernMarkers, resolveWorkshopTavernMarkerSourceEntryV1 } from './marker-source';
import { workshopTavernMarkerSourceVectorsV1 } from './vectors';

describe('marker-source rule', () => {
  it.each(workshopTavernMarkerSourceVectorsV1.map(
    (vector) => [vector.name, vector] as const,
  ))('%s', (_name, { input, expected }) => {
    const result = resolveWorkshopTavernMarkerSourceEntryV1({
      ...input,
      ...indexWorkshopTavernMarkers(input.observedRegexes, input.observedWorldbookEntries),
    });

    if (expected.status === 'rejected') {
      expect(result).toEqual(expected);
    } else if (expected.kind === 'regex') {
      expect(result).toEqual({
        status: 'exact',
        kind: 'regex',
        regex: input.observedRegexes.find(({ id }) => id === expected.regexId),
      });
    } else {
      expect(result).toEqual({
        status: 'exact',
        kind: 'worldbook',
        entry: input.observedWorldbookEntries.find(({ uid }) => uid === expected.uid),
      });
    }
  });
});
