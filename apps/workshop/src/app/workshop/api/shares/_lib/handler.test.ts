import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopRegistryError } from '@daoyuan/registry/domain/errors';

import {
  crossSiteMutationHeaders,
  enabledWorkshopEnvironment,
  expectErrorEnvelope,
  expectPrivateNoStore,
  expectRefusedBeforeInput,
  jsonMutationRequest,
  type MutationHeaders,
} from '@/app/workshop/api/_lib/__tests__/handler-http';

import { handleCreateWorkshopShare } from './handler';

const ports = vi.hoisted(() => ({
  admit: vi.fn(),
  flag: vi.fn(),
  createShare: vi.fn(),
  loadPackage: vi.fn(),
  loadRelease: vi.fn(),
  readSession: vi.fn(),
}));

vi.mock('cloudflare:workers', async (original) => ({
  ...await original<typeof import('cloudflare:workers')>(),
  env: { WORKSHOP_ACCESS_FLAGS: { getBooleanDetails: ports.flag } },
}));
vi.mock('@daoyuan/auth/server/principal', () => ({ readVerifiedAuthSession: ports.readSession }));
vi.mock('@/app/workshop/api/_lib/site-rate-limit', () => ({ admitWorkshopApiIdentity: ports.admit }));
vi.mock('@/app/workshop/_lib/share-store', () => ({ workshopShareStore: () => ({ create: ports.createShare }) }));
vi.mock('@/app/workshop/_lib/public-registry', async (original) => ({
  isPublicRegistryNotFound: (await original<typeof import('@/app/workshop/_lib/public-registry')>()).isPublicRegistryNotFound,
  loadExactPublicPackageRelease: ports.loadRelease,
  loadLatestPublicPackage: ports.loadPackage,
}));

const packageId = 'dlc:daoyuan.snow';

function create(data: unknown, headers: MutationHeaders = {}) {
  const request = jsonMutationRequest('/workshop/api/shares', { schemaVersion: 1, data }, { headers });
  return { request, response: handleCreateWorkshopShare(request) };
}

beforeEach(() => {
  for (const port of Object.values(ports)) port.mockReset();
  ports.admit.mockResolvedValue(undefined);
  ports.flag.mockImplementation(async (key: string) => ({ value: key === 'workshop-personalized-shares' }));
  ports.createShare.mockResolvedValue(true);
  ports.loadPackage.mockResolvedValue({});
  ports.loadRelease.mockResolvedValue({});
  ports.readSession.mockResolvedValue({ principal: { provider: 'discord', subject: '42' } });
  for (const [name, value] of Object.entries(enabledWorkshopEnvironment)) vi.stubEnv(name, value);
  vi.stubEnv('DAOYUAN_ENVIRONMENT', 'production');
  return () => { vi.unstubAllEnvs(); };
});

describe('creating a Workshop share', () => {
  it.each([
    ['a package', { kind: 'package', packageId }],
    ['an exact release', { kind: 'release', packageId, version: '1.2.0' }],
  ])('stores %s with its message and answers its landing address in the sharer’s language', async (_, subject) => {
    const response = await create(
      { ...subject, message: ' Try this ' },
      { Referer: 'https://daoyuan.example/workshop/zh/packages/x' },
    ).response;

    expect(response.status).toBe(201);
    expectPrivateNoStore(response);
    const [id, stored] = ports.createShare.mock.calls[0]!;
    expect(stored).toEqual({ ...subject, message: 'Try this', locale: 'zh', createdAt: expect.any(String) });
    expect(await response.json()).toEqual({
      schemaVersion: 1, data: { url: `https://daoyuan.example/workshop/zh/share/${id}` },
    });
  });

  it.each([
    ['a subject the Wiki shares', { kind: 'wiki-entry', entryKind: 'character', entryId: 'x' }],
    ['a passage, which no package has', { kind: 'package', packageId, fragment: 'text' }],
    ['no subject', {}],
  ])('refuses %s', async (_, data) => {
    await expectErrorEnvelope(await create(data).response, 400, 'INVALID_REQUEST');
    expect(ports.createShare).not.toHaveBeenCalled();
  });

  it('stores nothing for a package the public Registry does not show', async () => {
    ports.loadPackage.mockRejectedValue(new WorkshopRegistryError('PACKAGE_NOT_FOUND', 'missing'));

    await expectErrorEnvelope(await create({ kind: 'package', packageId }).response, 404, 'NOT_FOUND');
    expect(ports.createShare).not.toHaveBeenCalled();
  });

  it('asks an anonymous visitor to sign in before reading the request', async () => {
    ports.readSession.mockResolvedValue(null);
    const { request, response } = create({ kind: 'package', packageId });

    await expectRefusedBeforeInput(await response, { request }, 401, 'AUTHENTICATION_REQUIRED');
  });

  it.each(crossSiteMutationHeaders)('refuses %s', async (_, headers) => {
    const { request, response } = create({ kind: 'package', packageId }, headers);

    await expectRefusedBeforeInput(await response, { request }, 403, 'FORBIDDEN');
    expect(ports.readSession).not.toHaveBeenCalled();
  });

  it('refuses a stale client before reading the Registry when the switch closes', async () => {
    vi.stubEnv('DAOYUAN_ENVIRONMENT', 'preview');
    ports.flag.mockResolvedValue({ value: false });

    await expectErrorEnvelope(await create({ kind: 'package', packageId }).response, 403, 'FORBIDDEN');
    expect(ports.loadPackage).not.toHaveBeenCalled();
    expect(ports.createShare).not.toHaveBeenCalled();
  });
});
