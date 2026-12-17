import { parsePackageGovernanceQuery } from '@/app/workshop/_lib/governance-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopIdentityError, type WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import {
  expectPrivateNoStore,
  inexactZoneFlagEnvironment,
  workshopRequest,
} from '@/app/workshop/api/_lib/__tests__/handler-http';

import {
  createPackageGovernanceHandlers,
} from './governance-handlers';

const listPublishedPackages = vi.hoisted(() => vi.fn<
  typeof import('@daoyuan/workshop-governance/moderation/server/package-governance').listWorkshopPublishedPackages
>());

vi.mock('@daoyuan/workshop-governance/moderation/server/package-governance', () => ({
  listWorkshopPublishedPackages: listPublishedPackages,
}));

const environment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
});
const allowPrimarySession = vi.fn(async () => undefined);
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39b01';
const transaction = {} as WorkshopDatabaseTransaction;
const moderator: WorkshopActor = {
  profileId: '019b1022-8a8e-7a86-96e8-3d458ac39b02',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: ['moderator'],
};

function request(query = ''): Request {
  return workshopRequest(`/workshop/api/admin/packages${query}`);
}

function requestIdentity(): WorkshopRequestIdentity<WorkshopDatabaseTransaction> {
  return {
    readActor: vi.fn(async () => moderator),
    withExistingActor: vi.fn(async (_request, callback) => ({
      actor: moderator,
      created: false as const,
      lookupKeyRotated: false,
      result: await callback(moderator, transaction),
    })),
    withMutationActor: vi.fn(async () => {
      throw new Error('Mutation identity must not be used for governance reads');
    }),
  };
}

beforeEach(() => {
  listPublishedPackages.mockReset().mockResolvedValue({
    items: [{
      packageRecordId,
      packageId: 'dlc:daoyuan.snow',
      packageType: 'dlc',
      title: 'Snow',
      publisherDisplayName: null,
      firstPublishedAt: '2026-07-19T01:00:00.000Z',
      latestVersion: '1.0.0',
      releaseCount: 1,
      availability: 'withdrawn',
      availabilityRevision: 3,
      availabilityUpdatedAt: '2026-07-19T02:00:00.000Z',
    }],
    nextCursor: null,
  });
});

describe('Workshop package governance HTTP handlers', () => {
  it('parses bounded filters and paired keyset cursors', () => {
    expect(parsePackageGovernanceQuery(request(
      '?schemaVersion=1&q=%20%E9%9B%AA%20&packageType=dlc&deletion=deleted&limit=25'
      + '&cursorFirstPublishedAt=2026-07-19T01%3A00%3A00.000Z'
      + '&cursorPackageId=dlc%3Adaoyuan.snow',
    ))).toEqual({
      search: '雪',
      packageType: 'dlc',
      deletion: 'deleted',
      limit: 25,
      cursor: {
        firstPublishedAt: '2026-07-19T01:00:00.000Z',
        packageId: 'dlc:daoyuan.snow',
      },
    });
    expect(parsePackageGovernanceQuery(request('?schemaVersion=2'))).toBeNull();
    expect(parsePackageGovernanceQuery(request('?schemaVersion=3'))).toBeNull();
    expect(parsePackageGovernanceQuery(request(
      '?cursorPackageId=dlc%3Adaoyuan.snow',
    ))).toBeNull();
    expect(parsePackageGovernanceQuery(request('?limit=101'))).toBeNull();
    expect(parsePackageGovernanceQuery(request('?packageType=mod&packageType=dlc')))
      .toBeNull();
    expect(parsePackageGovernanceQuery(request(`?q=${'a'.repeat(129)}`))).toBeNull();
    expect(parsePackageGovernanceQuery(request('?q=snow&q=rain'))).toBeNull();
  });

  it('returns an ownerless DLC in a private no-store envelope', async () => {
    const identity = requestIdentity();
    const handlers = createPackageGovernanceHandlers({
      requestIdentity: identity,
      requirePrimarySession: allowPrimarySession,
      environment,
    });
    const response = await handlers.listPublishedPackages(
      request('?packageType=dlc&deletion=deleted'),
    );
    expect(response.status).toBe(200);
    expectPrivateNoStore(response);
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    await expect(response.json()).resolves.toMatchObject({
      schemaVersion: 1,
      data: {
        items: [{
          packageType: 'dlc',
          title: 'Snow',
          publisherDisplayName: null,
          availability: 'withdrawn',
          availabilityRevision: 3,
          availabilityUpdatedAt: '2026-07-19T02:00:00.000Z',
        }],
      },
    });
    expect(listPublishedPackages).toHaveBeenCalledWith(
      moderator,
      transaction,
      expect.objectContaining({ packageType: 'dlc', deletion: 'deleted' }),
    );
    expect(identity.withExistingActor).toHaveBeenCalledWith(
      expect.any(Request),
      expect.any(Function),
      environment,
    );
    expect(identity.withMutationActor).not.toHaveBeenCalled();
  });

  it('applies the exact zone gate before identity resolution', async () => {
    const identity = requestIdentity();
    const handlers = createPackageGovernanceHandlers({
      requestIdentity: identity,
      requirePrimarySession: allowPrimarySession,
      environment: inexactZoneFlagEnvironment,
    });
    const response = await handlers.listPublishedPackages(request());
    expect(response.status).toBe(404);
    expect(identity.withExistingActor).not.toHaveBeenCalled();
    expect(listPublishedPackages).not.toHaveBeenCalled();
  });

  it('returns a privacy-safe forbidden response for missing governance capability', async () => {
    listPublishedPackages.mockRejectedValueOnce(
      new WorkshopIdentityError('FORBIDDEN', 'private role state'),
    );
    const response = await createPackageGovernanceHandlers({
      requestIdentity: requestIdentity(),
      requirePrimarySession: allowPrimarySession,
      environment,
    }).listPublishedPackages(request());
    expect(response.status).toBe(403);
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    const body = await response.text();
    expect(JSON.parse(body)).toMatchObject({ data: { code: 'FORBIDDEN' } });
    expect(body).not.toContain('private role state');
  });
});
