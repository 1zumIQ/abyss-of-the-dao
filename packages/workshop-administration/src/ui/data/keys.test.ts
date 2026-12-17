import { describe, expect, it } from 'vitest';

import { administrationDataInvalidations, administrationDataKeys } from './keys';

describe('Administration SWR resource keys', () => {
  it('enumerates exact mutation invalidations without cache predicates', () => {
    const publisherQueries = {
      punishments: { cursor: null, limit: 50 },
      roles: { cursor: null, limit: 50 },
      works: { cursor: null, limit: 50 },
    };
    expect(administrationDataInvalidations.publisherChanged(
      'publisher',
      publisherQueries,
    )).toEqual([
      administrationDataKeys.publisherDetail(
        'publisher',
        publisherQueries,
      ),
    ]);
    const packagesQuery = {
      search: '',
      packageType: 'all',
      deletion: 'all',
      cursor: null,
      limit: 50,
    } as const;
    expect(administrationDataInvalidations.packageChanged(packagesQuery))
      .toEqual([administrationDataKeys.packages(packagesQuery)]);
  });
});
