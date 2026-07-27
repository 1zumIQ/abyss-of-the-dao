import { describe, expect, it, vi } from 'vitest';

const packageGovernanceHandlers = vi.hoisted(() => ({
  listPublishedPackages: vi.fn<(request: Request) => Promise<Response>>(),
}));
const packageReleaseHandlers = vi.hoisted(() => ({
  readPackageReleases: vi.fn<
    (request: Request, params: Promise<Readonly<{ packageRecordId: string }>>) =>
    Promise<Response>
  >(),
  restoreRelease: vi.fn<
    (
      request: Request,
      params: Promise<Readonly<{ packageRecordId: string; releaseId: string }>>,
    ) => Promise<Response>
  >(),
  yankRelease: vi.fn<
    (
      request: Request,
      params: Promise<Readonly<{ packageRecordId: string; releaseId: string }>>,
    ) => Promise<Response>
  >(),
}));

vi.mock('./governance-runtime-handlers', () => ({
  workshopPackageGovernanceHttpHandlers: packageGovernanceHandlers,
}));
vi.mock('./release-runtime-handlers', () => ({
  workshopPackageReleaseHttpHandlers: packageReleaseHandlers,
}));

import * as releaseRoute from '../[packageRecordId]/releases/[releaseId]/route';
import * as restoreReleaseRoute from '../[packageRecordId]/releases/[releaseId]/restore/route';
import * as releasesRoute from '../[packageRecordId]/releases/route';
import * as packagesRoute from '../route';

const packageRecordId = '0198a111-2222-7333-8444-555555555551';
const releaseId = '0198a111-2222-7333-8444-555555555552';

describe('Workshop package governance runtime route wiring', () => {
  it('delegates collection reads without decoding or replacing the Response', async () => {
    const request = new Request(
      'https://daoyuan.example/workshop/api/admin/packages?limit=20',
    );
    const response = Response.json({ schemaVersion: 1, data: { items: [] } });
    packageGovernanceHandlers.listPublishedPackages.mockResolvedValueOnce(response);

    await expect(packagesRoute.GET(request)).resolves.toBe(response);
    expect(packageGovernanceHandlers.listPublishedPackages)
      .toHaveBeenCalledExactlyOnceWith(request);
  });

  it('forwards the exact request and unresolved route params to release reads', async () => {
    const request = new Request(
      `https://daoyuan.example/workshop/api/admin/packages/${packageRecordId}/releases`,
    );
    const params = Promise.resolve({ packageRecordId });
    const response = Response.json({ schemaVersion: 1, data: { items: [] } });
    packageReleaseHandlers.readPackageReleases.mockResolvedValueOnce(response);

    await expect(releasesRoute.GET(request, { params })).resolves.toBe(response);
    expect(packageReleaseHandlers.readPackageReleases)
      .toHaveBeenCalledExactlyOnceWith(request, params);
  });

  it('forwards release moderation commands to the authenticated adapter', async () => {
    const yankRequest = new Request(
      `https://daoyuan.example/workshop/api/admin/packages/${packageRecordId}/releases/${releaseId}`,
      { method: 'DELETE' },
    );
    const restoreRequest = new Request(
      `https://daoyuan.example/workshop/api/admin/packages/${packageRecordId}/releases/${releaseId}/restore`,
      { method: 'POST' },
    );
    const yankParams = Promise.resolve({ packageRecordId, releaseId });
    const restoreParams = Promise.resolve({ packageRecordId, releaseId });
    const yankResponse = Response.json({ schemaVersion: 1, data: { yanked: true } });
    const restoreResponse = Response.json({
      schemaVersion: 1,
      data: { restored: true },
    });
    packageReleaseHandlers.yankRelease.mockResolvedValueOnce(yankResponse);
    packageReleaseHandlers.restoreRelease.mockResolvedValueOnce(restoreResponse);

    await expect(releaseRoute.DELETE(yankRequest, { params: yankParams }))
      .resolves.toBe(yankResponse);
    await expect(restoreReleaseRoute.POST(
      restoreRequest,
      { params: restoreParams },
    )).resolves.toBe(restoreResponse);
    expect(packageReleaseHandlers.yankRelease)
      .toHaveBeenCalledExactlyOnceWith(yankRequest, yankParams);
    expect(packageReleaseHandlers.restoreRelease)
      .toHaveBeenCalledExactlyOnceWith(restoreRequest, restoreParams);
  });

  it('keeps every route on the dynamic Node runtime', () => {
    for (const route of [
      packagesRoute,
      releasesRoute,
      releaseRoute,
      restoreReleaseRoute,
    ]) {
      expect(route.runtime).toBe('nodejs');
      expect(route.dynamic).toBe('force-dynamic');
    }
  });
});
