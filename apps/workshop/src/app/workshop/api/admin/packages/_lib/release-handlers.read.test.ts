import { describe, expect, it, vi } from 'vitest';

import type {
  WorkshopPackageReleaseModerationRequestService,
  WorkshopPackageReleaseReadRequestService,
} from '@/modules/moderation/server';

import {
  createWorkshopPackageReleaseHttpHandlers,
  parseWorkshopPackageReleaseGovernanceQuery,
} from './release-handlers';

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39901';
const releaseId = '019b1022-8a8e-7a86-96e8-3d458ac39902';
const origin = 'https://daoyuan.example';
const environment = Object.freeze({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' });
const allowPrimarySession = vi.fn(async () => undefined);
const model = {
  package: {
    packageRecordId,
    packageId: 'dlc:daoyuan.snow',
    packageType: 'dlc' as const,
    ownerPublisherId: null,
    firstPublishedAt: '2026-07-19T00:00:00.000Z',
    availability: 'withdrawn' as const,
    availabilityRevision: 1,
    availabilityUpdatedAt: '2026-07-19T02:00:00.000Z',
  },
  items: [{
    releaseId,
    version: '1.2.3',
    publishedAt: '2026-07-19T00:00:00.000Z',
    availability: 'yanked' as const,
    availabilityRevision: 1,
    availabilityUpdatedAt: '2026-07-19T01:00:00.000Z',
    yankedAt: '2026-07-19T01:00:00.000Z',
  }],
  nextCursor: null,
};

function request(search = '') {
  return new Request(
    `${origin}/workshop/api/admin/packages/${packageRecordId}/releases${search}`,
  );
}

function service(): WorkshopPackageReleaseReadRequestService {
  return {
    readPackageReleases: vi.fn(async () => model),
  };
}

const moderationService: WorkshopPackageReleaseModerationRequestService = {
  yankRelease: vi.fn(async () => {
    throw new Error('unused Release mutation');
  }),
  restoreRelease: vi.fn(async () => {
    throw new Error('unused Release mutation');
  }),
};

function handlers(
  readService: WorkshopPackageReleaseReadRequestService,
  overrides: Partial<Parameters<typeof createWorkshopPackageReleaseHttpHandlers>[0]> = {},
) {
  return createWorkshopPackageReleaseHttpHandlers({
    getModerationRequestService: () => moderationService,
    getReadRequestService: () => readService,
    evaluateMutationRequest: () => ({ ok: true }),
    environment,
    ...overrides,
    requirePrimarySession:
      overrides.requirePrimarySession ?? allowPrimarySession,
  });
}

describe('Workshop PackageRelease governance HTTP handlers', () => {
  it('returns a bounded no-store V1 read model including withdrawn packages', async () => {
    const routeService = service();
    const http = handlers(routeService);
    const response = await http.readPackageReleases(
      request('?limit=50'),
      Promise.resolve({ packageRecordId }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: model,
    });
    expect(routeService.readPackageReleases).toHaveBeenCalledWith(
      expect.any(Request),
      packageRecordId,
      { cursor: null, limit: 50 },
      environment,
    );
  });

  it('parses only paired stable cursors and a 1..50 limit', () => {
    expect(parseWorkshopPackageReleaseGovernanceQuery(request(
      `?cursorPublishedAt=${encodeURIComponent(model.items[0].publishedAt)}`
      + `&cursorReleaseId=${releaseId}&limit=1`,
    ))).toEqual({
      cursor: {
        publishedAt: model.items[0].publishedAt,
        releaseId,
      },
      limit: 1,
    });
    for (const search of [
      '?cursorReleaseId=' + releaseId,
      '?limit=51',
      '?limit=01',
      '?future=true',
      '?limit=1&limit=2',
      '?schemaVersion=2',
    ]) {
      expect(parseWorkshopPackageReleaseGovernanceQuery(request(search))).toBeNull();
    }
  });

  it('returns hidden 404 for missing packages and disabled zone', async () => {
    const routeService = service();
    vi.mocked(routeService.readPackageReleases).mockResolvedValueOnce(null);
    const enabled = handlers(routeService);
    await expect(enabled.readPackageReleases(
      request(),
      Promise.resolve({ packageRecordId }),
    )).resolves.toMatchObject({ status: 404 });

    const getRequestService = vi.fn(() => routeService);
    const disabled = handlers(routeService, {
      getReadRequestService: getRequestService,
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE' },
    });
    await expect(disabled.readPackageReleases(
      request(),
      Promise.resolve({ packageRecordId }),
    )).resolves.toMatchObject({ status: 404 });
    expect(getRequestService).not.toHaveBeenCalled();
  });
});
