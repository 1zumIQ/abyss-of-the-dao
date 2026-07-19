import { describe, expect, it } from '@jest/globals';

import { parsePackageGovernancePageQuery } from './package-governance-query';

describe('package governance page query', () => {
  it('normalizes filters and keyset pagination', () => {
    expect(parsePackageGovernancePageQuery({
      packageType: 'mod',
      deletion: 'active',
      cursorFirstPublishedAt: '2026-07-19T01:00:00.000Z',
      cursorPackageId: `mod:pub_v1_${'a'.repeat(32)}.snow`,
    })).toEqual({
      packageType: 'mod',
      deletion: 'active',
      cursor: {
        firstPublishedAt: '2026-07-19T01:00:00.000Z',
        packageId: `mod:pub_v1_${'a'.repeat(32)}.snow`,
      },
      limit: 50,
    });
  });

  it.each([
    { unknown: 'value' },
    { packageType: ['mod', 'dlc'] },
    { cursorFirstPublishedAt: '2026-07-19T01:00:00.000Z' },
    { deletion: 'hidden' },
  ])('rejects an invalid route query %#', (query) => {
    expect(parsePackageGovernancePageQuery(query)).toBeNull();
  });
});
