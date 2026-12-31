import {
  packageGovernanceRoute,
  packageReleaseGovernanceRoute,
  publisherAdministrationListRoute,
} from '@daoyuan/workshop-administration/routes';
import { describe, expect, it } from 'vitest';

import {
  parsePackageGovernanceQuery,
  parseReleaseGovernanceQuery,
  parsePublisherListQuery,
} from './governance-query';

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39601';
const pageParameters = (route: string) => Object.fromEntries(new URL(route, 'https://daoyuan.example').searchParams);
const apiRequest = (route: string) => new Request(new URL(route, 'https://daoyuan.example'));

/** The page links and the API reads share these parameters, and one parser reads both. */
describe('administration list links', () => {
  it('lead back to the publisher list they were built from', () => {
    const query = {
      search: 'snow & rain', status: 'banned', role: 'admin', cursor: `pub_v1_${'a'.repeat(32)}`,
    } as const;
    const route = publisherAdministrationListRoute(query);
    expect(parsePublisherListQuery(pageParameters(route))).toMatchObject(query);
    expect(parsePublisherListQuery(apiRequest(route))).toMatchObject(query);
  });

  it('lead back to the work list they were built from', () => {
    const query = {
      search: 'snow', packageType: 'mod', deletion: 'deleted',
      cursor: { firstPublishedAt: '2026-07-19T01:00:00.000Z', packageId: 'dlc:daoyuan.snow' },
    } as const;
    const route = packageGovernanceRoute(query);
    expect(parsePackageGovernanceQuery(pageParameters(route))).toMatchObject(query);
    expect(parsePackageGovernanceQuery(apiRequest(route))).toMatchObject(query);
  });

  it('lead back to the version page they were built from', () => {
    const cursor = { publishedAt: '2026-07-19T01:00:00.000Z', releaseId: packageRecordId };
    const route = packageReleaseGovernanceRoute(packageRecordId, { cursor });
    expect(parseReleaseGovernanceQuery(pageParameters(route))).toMatchObject({ cursor });
    expect(parseReleaseGovernanceQuery(apiRequest(route))).toMatchObject({ cursor });
  });

  it('name no parameter for a default filter', () => {
    expect(packageGovernanceRoute({ search: '', packageType: 'all', deletion: 'all', cursor: null }))
      .toBe('/workshop/admin/packages');
    expect(publisherAdministrationListRoute({ search: '', status: 'all', role: 'all', cursor: null }))
      .toBe('/workshop/admin/publishers');
  });
});
