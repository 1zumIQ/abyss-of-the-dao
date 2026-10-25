import { describe, expect, it } from 'vitest';

import { authoringDataInvalidations, authoringDataKeys } from './data-keys';

describe('Authoring SWR resource keys', () => {
  it('pins findings and revision projections to their immutable identity', () => {
    expect(authoringDataKeys.validationFindings('draft', 'run', 100)).toEqual([
      'workshop-data',
      'authoring',
      'validation-findings',
      'draft',
      'run',
      100,
    ]);
    expect(authoringDataKeys.draftDiff('draft', 7)).toEqual([
      'workshop-data',
      'authoring',
      'draft-diff',
      'draft',
      7,
    ]);
  });

  it('enumerates exact mutation invalidations without cache predicates', () => {
    expect(authoringDataInvalidations.packageChanged()).toEqual([
      authoringDataKeys.dashboard(),
    ]);
  });
});
