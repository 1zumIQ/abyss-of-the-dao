import { describe, expect, it } from 'vitest';

import { indexWorkshopTavernMarkers } from './marker-source';
import { resolveWorkshopTavernUnrecordedLedgerRegexV1 } from './unrecorded-ledger-regex';
import { workshopTavernUnrecordedLedgerRegexVectorsV1 } from './vectors';

describe('unrecorded Ledger Regex rule', () => {
  it.each(workshopTavernUnrecordedLedgerRegexVectorsV1.map(
    (vector) => [vector.name, vector] as const,
  ))('%s', (_name, { input, expected }) => {
    const result = resolveWorkshopTavernUnrecordedLedgerRegexV1({
      ...input,
      observedRegexIds: new Set(input.observedRegexes.map(({ id }) => id)),
      ...indexWorkshopTavernMarkers(input.observedRegexes, []),
    });

    if (expected.status === 'stand-in') {
      expect(result).toEqual({
        status: 'stand-in',
        regex: input.observedRegexes.find(({ id }) => id === expected.regexId),
      });
    } else {
      expect(result).toEqual(expected);
    }
  });
});
