import { describe, expect, it } from 'vitest';

import { parsePackageGovernanceQuery, parseReleaseGovernanceQuery } from '@/app/workshop/_lib/governance-query';

describe('package governance page query', () => {
  it('normalizes search, filters and keyset pagination', () => {
    expect(parsePackageGovernanceQuery({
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
    expect(parsePackageGovernanceQuery({})).toMatchObject({ search: '' });
  });

  it('shares release cursors with the API while reserving version and limit for requests', () => {
    const cursor = { publishedAt: '2026-07-19T01:00:00.000Z', releaseId: '019b1022-8a8e-7a86-96e8-3d458ac39601' };
    const params = { cursorPublishedAt: cursor.publishedAt, cursorReleaseId: cursor.releaseId };
    const request = (query: Record<string, string>) => new Request(`https://workshop.example/?${new URLSearchParams(query)}`);
    const api = { ...params, schemaVersion: '1', limit: '10' };
    expect(parseReleaseGovernanceQuery(params)).toEqual({ cursor, limit: 50 });
    expect(parseReleaseGovernanceQuery(request(api))).toEqual({ cursor, limit: 10 });
    expect(parseReleaseGovernanceQuery(api)).toBeNull();
    expect(parseReleaseGovernanceQuery({ cursorReleaseId: cursor.releaseId })).toBeNull();
    const empty = { ...params, cursorPublishedAt: '' };
    expect(parseReleaseGovernanceQuery(empty)).toEqual({ cursor: null, limit: 50 });
    expect(parseReleaseGovernanceQuery(request(empty))).toBeNull();
  });

  it.each([
    { unknown: 'value' },
    { packageType: ['mod', 'dlc'] },
    { q: ['snow', 'rain'] },
    { q: 'a'.repeat(129) },
    { cursorFirstPublishedAt: '2026-07-19T01:00:00.000Z' },
    { deletion: 'hidden' },
  ])('rejects an invalid route query %#', (query) => {
    expect(parsePackageGovernanceQuery(query)).toBeNull();
  });
});
