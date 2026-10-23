import { describe, expect, it } from 'vitest';

import { preservesWorkshopTavernLedgerRegexV1 } from './preserved-ledger-regex';
import { workshopTavernPreservedLedgerRegexVectorsV1 } from './vectors';

describe('preserved Ledger Regex rule', () => {
  it.each(workshopTavernPreservedLedgerRegexVectorsV1.map(
    (vector) => [vector.name, vector] as const,
  ))('%s', (_name, { input, expected }) => {
    expect(preservesWorkshopTavernLedgerRegexV1(input)).toBe(expected);
  });
});
