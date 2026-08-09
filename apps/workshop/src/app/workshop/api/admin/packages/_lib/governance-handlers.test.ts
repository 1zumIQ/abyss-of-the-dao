import { describe, expect, it, vi } from 'vitest';

import { WorkshopIdentityError } from '@/modules/identity/domain';
import type {
  WorkshopPackageGovernanceRequestService,
} from '@/modules/moderation/server';

import {
  createWorkshopPackageGovernanceHttpHandlers,
  parseWorkshopPackageGovernanceQuery,
} from './governance-handlers';

const environment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
});
const allowPrimarySession = vi.fn(async () => undefined);
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39b01';

function request(query = ''): Request {
  return new Request(`https://daoyuan.example/workshop/api/admin/packages${query}`);
}

function service(): WorkshopPackageGovernanceRequestService {
  return {
    listPublishedPackages: vi.fn(async () => ({
      items: [{
        packageRecordId,
        packageId: 'dlc:daoyuan.snow',
        packageType: 'dlc' as const,
        ownerPublisherId: null,
        firstPublishedAt: '2026-07-19T01:00:00.000Z',
        availability: 'withdrawn' as const,
        availabilityRevision: 3,
        availabilityUpdatedAt: '2026-07-19T02:00:00.000Z',
        deletedAt: '2026-07-19T02:00:00.000Z',
        updatedAt: '2026-07-19T02:00:00.000Z',
        latestRelease: {
          version: '1.0.0',
          publishedAt: '2026-07-19T01:00:00.000Z',
        },
        releaseCount: 1,
      }],
      nextCursor: null,
    })),
  };
}

describe('Workshop package governance HTTP handlers', () => {
  it('parses bounded filters and paired keyset cursors', () => {
    expect(parseWorkshopPackageGovernanceQuery(request(
      '?schemaVersion=1&packageType=dlc&deletion=deleted&limit=25'
      + '&cursorFirstPublishedAt=2026-07-19T01%3A00%3A00.000Z'
      + '&cursorPackageId=dlc%3Adaoyuan.snow',
    ))).toEqual({
      packageType: 'dlc',
      deletion: 'deleted',
      limit: 25,
      cursor: {
        firstPublishedAt: '2026-07-19T01:00:00.000Z',
        packageId: 'dlc:daoyuan.snow',
      },
    });
    expect(parseWorkshopPackageGovernanceQuery(request('?schemaVersion=2'))).toEqual({
      packageType: 'all',
      deletion: 'all',
      cursor: null,
      limit: 50,
    });
    expect(parseWorkshopPackageGovernanceQuery(request('?schemaVersion=3'))).toBeNull();
    expect(parseWorkshopPackageGovernanceQuery(request(
      '?cursorPackageId=dlc%3Adaoyuan.snow',
    ))).toBeNull();
    expect(parseWorkshopPackageGovernanceQuery(request('?limit=101'))).toBeNull();
    expect(parseWorkshopPackageGovernanceQuery(request('?packageType=mod&packageType=dlc')))
      .toBeNull();
  });

  it('returns an ownerless DLC in a private no-store envelope', async () => {
    const routeService = service();
    const handlers = createWorkshopPackageGovernanceHttpHandlers({
      getRequestService: () => routeService,
      requirePrimarySession: allowPrimarySession,
      environment,
    });
    const response = await handlers.listPublishedPackages(
      request('?packageType=dlc&deletion=deleted'),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('vercel-cdn-cache-control')).toBe('no-store');
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    await expect(response.json()).resolves.toMatchObject({
      schemaVersion: 2,
      data: {
        items: [{
          packageType: 'dlc',
          ownerPublisherId: null,
          availability: 'withdrawn',
          availabilityRevision: 3,
          availabilityUpdatedAt: '2026-07-19T02:00:00.000Z',
        }],
      },
    });
    expect(routeService.listPublishedPackages).toHaveBeenCalledWith(
      expect.any(Request),
      expect.objectContaining({ packageType: 'dlc', deletion: 'deleted' }),
      environment,
    );
  });

  it('applies the exact zone gate before service composition', async () => {
    const getRequestService = vi.fn(() => service());
    const handlers = createWorkshopPackageGovernanceHttpHandlers({
      getRequestService,
      requirePrimarySession: allowPrimarySession,
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE' },
    });
    const response = await handlers.listPublishedPackages(request());
    expect(response.status).toBe(404);
    expect(getRequestService).not.toHaveBeenCalled();
  });

  it('returns a privacy-safe forbidden response for missing governance capability', async () => {
    const routeService = service();
    vi.mocked(routeService.listPublishedPackages).mockRejectedValueOnce(
      new WorkshopIdentityError('FORBIDDEN', 'private role state'),
    );
    const response = await createWorkshopPackageGovernanceHttpHandlers({
      getRequestService: () => routeService,
      requirePrimarySession: allowPrimarySession,
      environment,
    }).listPublishedPackages(request());
    expect(response.status).toBe(403);
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    const body = await response.text();
    expect(body).toContain('FORBIDDEN');
    expect(body).not.toContain('private role state');
  });
});
