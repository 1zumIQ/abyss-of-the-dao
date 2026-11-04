import { describe, expect, it } from 'vitest';

import { attachedEntryContentSchemaV1 } from './entry-content';

describe('entry-content attachment response', () => {
  const result = (revision: number, status: 'attached' | 'unchanged') => ({
    schemaVersion: 1,
    data: {
      draftId: '019b1022-8a8e-7a86-96e8-3d458ac37005',
      entryId: 'entry_019b1022-8a8e-7a86-96e8-3d458ac37006',
      revision,
      status,
    },
  });

  it('accepts an unchanged replacement in an untouched revision-zero Draft', () => {
    expect(attachedEntryContentSchemaV1.parse(result(0, 'unchanged')).data.revision).toBe(0);
  });

  it('rejects a negative revision', () => {
    expect(attachedEntryContentSchemaV1.safeParse(result(-1, 'attached')).success).toBe(false);
  });
});
