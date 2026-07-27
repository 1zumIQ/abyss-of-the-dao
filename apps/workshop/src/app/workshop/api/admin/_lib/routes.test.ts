import { describe, expect, it, vi } from 'vitest';

const publisherHandlers = vi.hoisted(() => ({
  getPublisher: vi.fn(),
  grantRole: vi.fn(),
  listPublishers: vi.fn(),
  listPunishments: vi.fn(),
  listReleases: vi.fn(),
  listRoleHistory: vi.fn(),
  revokeRole: vi.fn(),
  setStatus: vi.fn(),
}));

vi.mock('./runtime-handlers', () => ({
  workshopPublisherAdminHttpHandlers: publisherHandlers,
}));

import * as punishmentsRoute from '../publishers/[publisherId]/punishments/route';
import * as publisherReleasesRoute from '../publishers/[publisherId]/releases/route';
import * as publisherRoute from '../publishers/[publisherId]/route';
import * as publisherStatusRoute from '../publishers/[publisherId]/status/route';
import * as publishersRoute from '../publishers/route';
import * as roleRoute from '../roles/[publisherId]/[role]/route';
import * as roleHistoryRoute from '../roles/[publisherId]/route';

const publisherId = `pub_v1_${'a'.repeat(32)}`;

function responseFor(operation: string): Response {
  return Response.json({ schemaVersion: 1, data: { operation } });
}

describe('Workshop publisher administration route wiring', () => {
  it('delegates publisher reads and returns each adapter Response unchanged', async () => {
    const listRequest = new Request(
      'https://daoyuan.example/workshop/api/admin/publishers?limit=20',
    );
    const detailRequest = new Request(
      `https://daoyuan.example/workshop/api/admin/publishers/${publisherId}`,
    );
    const punishmentsRequest = new Request(
      `https://daoyuan.example/workshop/api/admin/publishers/${publisherId}/punishments`,
    );
    const releasesRequest = new Request(
      `https://daoyuan.example/workshop/api/admin/publishers/${publisherId}/releases`,
    );
    const roleHistoryRequest = new Request(
      `https://daoyuan.example/workshop/api/admin/roles/${publisherId}`,
    );
    const detailParams = Promise.resolve({ publisherId });
    const punishmentsParams = Promise.resolve({ publisherId });
    const releasesParams = Promise.resolve({ publisherId });
    const roleHistoryParams = Promise.resolve({ publisherId });
    const listResponse = responseFor('list-publishers');
    const detailResponse = responseFor('get-publisher');
    const punishmentsResponse = responseFor('list-punishments');
    const releasesResponse = responseFor('list-releases');
    const roleHistoryResponse = responseFor('list-role-history');
    publisherHandlers.listPublishers.mockResolvedValueOnce(listResponse);
    publisherHandlers.getPublisher.mockResolvedValueOnce(detailResponse);
    publisherHandlers.listPunishments.mockResolvedValueOnce(punishmentsResponse);
    publisherHandlers.listReleases.mockResolvedValueOnce(releasesResponse);
    publisherHandlers.listRoleHistory.mockResolvedValueOnce(roleHistoryResponse);

    await expect(publishersRoute.GET(listRequest)).resolves.toBe(listResponse);
    await expect(publisherRoute.GET(
      detailRequest,
      { params: detailParams },
    )).resolves.toBe(detailResponse);
    await expect(punishmentsRoute.GET(
      punishmentsRequest,
      { params: punishmentsParams },
    )).resolves.toBe(punishmentsResponse);
    await expect(publisherReleasesRoute.GET(
      releasesRequest,
      { params: releasesParams },
    )).resolves.toBe(releasesResponse);
    await expect(roleHistoryRoute.GET(
      roleHistoryRequest,
      { params: roleHistoryParams },
    )).resolves.toBe(roleHistoryResponse);

    expect(publisherHandlers.listPublishers)
      .toHaveBeenCalledExactlyOnceWith(listRequest);
    expect(publisherHandlers.getPublisher)
      .toHaveBeenCalledExactlyOnceWith(detailRequest, detailParams);
    expect(publisherHandlers.listPunishments)
      .toHaveBeenCalledExactlyOnceWith(punishmentsRequest, punishmentsParams);
    expect(publisherHandlers.listReleases)
      .toHaveBeenCalledExactlyOnceWith(releasesRequest, releasesParams);
    expect(publisherHandlers.listRoleHistory)
      .toHaveBeenCalledExactlyOnceWith(roleHistoryRequest, roleHistoryParams);
  });

  it('delegates decoded publisher mutations to the authenticated adapter boundary', async () => {
    const statusRequest = new Request(
      `https://daoyuan.example/workshop/api/admin/publishers/${publisherId}/status`,
      { method: 'PUT' },
    );
    const grantRequest = new Request(
      `https://daoyuan.example/workshop/api/admin/roles/${publisherId}/moderator`,
      { method: 'PUT' },
    );
    const revokeRequest = new Request(
      `https://daoyuan.example/workshop/api/admin/roles/${publisherId}/moderator`,
      { method: 'DELETE' },
    );
    const statusParams = Promise.resolve({ publisherId });
    const grantParams = Promise.resolve({ publisherId, role: 'moderator' });
    const revokeParams = Promise.resolve({ publisherId, role: 'moderator' });
    const statusResponse = responseFor('set-status');
    const grantResponse = responseFor('grant-role');
    const revokeResponse = responseFor('revoke-role');
    publisherHandlers.setStatus.mockResolvedValueOnce(statusResponse);
    publisherHandlers.grantRole.mockResolvedValueOnce(grantResponse);
    publisherHandlers.revokeRole.mockResolvedValueOnce(revokeResponse);

    await expect(publisherStatusRoute.PUT(
      statusRequest,
      { params: statusParams },
    )).resolves.toBe(statusResponse);
    await expect(roleRoute.PUT(
      grantRequest,
      { params: grantParams },
    )).resolves.toBe(grantResponse);
    await expect(roleRoute.DELETE(
      revokeRequest,
      { params: revokeParams },
    )).resolves.toBe(revokeResponse);

    expect(publisherHandlers.setStatus)
      .toHaveBeenCalledExactlyOnceWith(statusRequest, statusParams);
    expect(publisherHandlers.grantRole)
      .toHaveBeenCalledExactlyOnceWith(grantRequest, grantParams);
    expect(publisherHandlers.revokeRole)
      .toHaveBeenCalledExactlyOnceWith(revokeRequest, revokeParams);
  });

  it('keeps every route on the dynamic Node runtime', () => {
    for (const route of [
      publishersRoute,
      publisherRoute,
      punishmentsRoute,
      publisherReleasesRoute,
      publisherStatusRoute,
      roleHistoryRoute,
      roleRoute,
    ]) {
      expect(route.runtime).toBe('nodejs');
      expect(route.dynamic).toBe('force-dynamic');
    }
  });
});
