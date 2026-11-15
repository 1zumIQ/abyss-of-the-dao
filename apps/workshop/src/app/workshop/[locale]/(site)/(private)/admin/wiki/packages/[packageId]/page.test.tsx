import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';

const runtime = vi.hoisted(() => ({
  requireAccess: vi.fn<(request: Request) => Promise<void>>(),
  find: vi.fn<(actor: unknown, transaction: unknown, packageId: string) => Promise<string | null>>(),
}));

vi.mock('@daoyuan/workshop-governance/administration/server/access-policy', () => ({
  requireWikiContentAdministrationAccess: runtime.requireAccess,
}));
vi.mock('@daoyuan/workshop-governance/moderation/server/release-governance', () => ({
  findWorkshopPackageRecordId: runtime.find,
}));
vi.mock('@/app/workshop/_lib/private-page-request', () => ({
  createPrivateWorkshopPageRequest: async (pathname: string) => new Request(`http://workshop.internal${pathname}`),
  workshopPageRequestIdentity: {
    withReadOnlyActor: async (_request: unknown, callback: (actor: unknown, transaction: unknown) => unknown) => ({
      result: await callback({}, {}),
    }),
  },
}));

import LegacyWikiPackageEntriesPage from './page';

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39c01';
const packageId = `mod:pub_v1_${'a'.repeat(32)}.snow`;

function open(segment = encodeURIComponent(packageId)) {
  return LegacyWikiPackageEntriesPage({ params: Promise.resolve({ packageId: segment }) });
}

function redirectTo(location: string) {
  return { digest: `NEXT_REDIRECT;replace;${location};307;` };
}

beforeEach(() => {
  vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
  runtime.requireAccess.mockResolvedValue(undefined);
  runtime.find.mockResolvedValue(packageRecordId);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('Legacy Wiki package entries page', () => {
  it('leads to the work\'s Wiki entries tab by its record ID', async () => {
    await expect(open()).rejects.toMatchObject(
      redirectTo(`/workshop/admin/packages/${packageRecordId}/wiki`),
    );
    expect(runtime.find).toHaveBeenCalledWith({}, {}, packageId);
  });

  it('resolves nothing before access is granted and leads to the Works search', async () => {
    runtime.requireAccess.mockRejectedValue(new WorkshopIdentityError('FORBIDDEN', 'denied'));

    await expect(open()).rejects.toMatchObject(
      redirectTo(`/workshop/admin/packages?q=${encodeURIComponent(packageId)}`),
    );
    expect(runtime.find).not.toHaveBeenCalled();
  });

  it('leads to the Works search when no published work has the package ID', async () => {
    runtime.find.mockResolvedValue(null);

    await expect(open()).rejects.toMatchObject(
      redirectTo(`/workshop/admin/packages?q=${encodeURIComponent(packageId)}`),
    );
  });

  it('answers not found for a segment that is not a package ID', async () => {
    await expect(open('not%20a%20package')).rejects.toMatchObject({
      digest: expect.stringMatching(/^NEXT_HTTP_ERROR_FALLBACK;404/u),
    });
  });
});
