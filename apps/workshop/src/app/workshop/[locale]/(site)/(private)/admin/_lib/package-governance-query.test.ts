import { describe, expect, it } from 'vitest';

import { parsePackageGovernancePageQuery } from './package-governance-query';

describe('package governance page query', () => {
  it('normalizes search, filters and keyset pagination', () => {
    expect(parsePackageGovernancePageQuery({
      q: '  Snow  peak ',
      packageType: 'mod',
      deletion: 'active',
      cursorFirstPublishedAt: '2026-07-19T01:00:00.000Z',
      cursorPackageId: `mod:pub_v1_${'a'.repeat(32)}.snow`,
    })).toEqual({
      search: 'Snow peak',
      packageType: 'mod',
      deletion: 'active',
      cursor: {
        firstPublishedAt: '2026-07-19T01:00:00.000Z',
        packageId: `mod:pub_v1_${'a'.repeat(32)}.snow`,
      },
      limit: 50,
    });
    expect(parsePackageGovernancePageQuery({})).toMatchObject({ search: '' });
  });

  it.each([
    { unknown: 'value' },
    { packageType: ['mod', 'dlc'] },
    { q: ['snow', 'rain'] },
    { q: 'a'.repeat(129) },
    { cursorFirstPublishedAt: '2026-07-19T01:00:00.000Z' },
    { deletion: 'hidden' },
  ])('rejects an invalid route query %#', (query) => {
    expect(parsePackageGovernancePageQuery(query)).toBeNull();
  });
});
