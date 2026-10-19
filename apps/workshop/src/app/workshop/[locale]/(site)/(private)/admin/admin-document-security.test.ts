import {
  readAuthSessionRuntimeConfig,
} from '@daoyuan/auth/session/config';
import {
  createDiscordSessionToken,
} from '@daoyuan/auth/session/server';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  workshopCardManifestAdminHttpHandlers,
} from '../../../../api/admin/card-manifests/_lib/runtime-handlers';

const cardManifestRuntime = vi.hoisted(() => ({
  readActor: vi.fn(),
  readView: vi.fn(),
}));

vi.mock('@/app/workshop/_lib/request-identity-runtime', () => ({
  createWorkshopRegistryBackedRequestIdentity: () => ({
    readActor: cardManifestRuntime.readActor,
  }),
}));

vi.mock('@/modules/administration/server/card-manifest', () => ({
  readCardManifestAdministrationView: cardManifestRuntime.readView,
}));

type HeaderRule = Readonly<{
  source: string;
  headers: readonly Readonly<{ key: string; value: string }>[];
}>;

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe('Workshop administration document boundary', () => {
  it('applies one anti-framing policy before any administration page result', async () => {
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'false');
    vi.stubEnv('DAOYUAN_WORKSHOP_PLATFORM_PROVIDER', 'vercel');
    const configModuleUrl = new URL('../../../../../../../next.config.mjs', import.meta.url);
    configModuleUrl.searchParams.set('admin-document-security', String(Date.now()));
    const configModule = await import(configModuleUrl.href) as {
      default: (
        phase: string,
        context: object,
      ) => Promise<{ headers(): Promise<readonly HeaderRule[]> }>;
    };
    const config = await configModule.default('phase-test', {});
    const rules = await config.headers();
    const administration = rules.find(
      (rule) => rule.source === '/workshop/admin/:path*',
    );

    expect(administration?.headers).toEqual([
      { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
      { key: 'X-Frame-Options', value: 'DENY' },
    ]);
    expect(rules.filter((rule) => rule.headers.some(
      (header) => header.key.toLowerCase() === 'content-security-policy',
    )).map((rule) => rule.source)).toEqual([
      '/workshop/embed/:path*',
      '/workshop/admin/:path*',
    ]);
  });

  it('rejects an embed-only card-manifest session before resolving administrator data', async () => {
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
    vi.stubEnv('VERCEL_ENV', 'development');
    vi.stubEnv(
      'DAOYUAN_AUTH_SESSION_SECRET',
      Buffer.alloc(32, 7).toString('base64'),
    );
    cardManifestRuntime.readActor.mockResolvedValue({
      profileId: '01890d57-02d8-7cc1-98a1-123456789abc',
      publisherId: `pub_v1_${'a'.repeat(32)}`,
      status: 'active',
      roles: ['admin'],
    });
    cardManifestRuntime.readView.mockResolvedValue(null);
    const { token } = await createDiscordSessionToken({
      id: '123456789012345678',
      username: 'snow',
      displayName: 'Snow',
      avatarHash: null,
    }, readAuthSessionRuntimeConfig(process.env), DAOYUAN_WIKI_LEGAL_VERSION, new Date());
    const request = (cookieName: string) => new Request(
      'https://daoyuan.example/workshop/api/admin/card-manifests',
      { headers: { Cookie: `${cookieName}=${token}` } },
    );

    const embedResponse = await workshopCardManifestAdminHttpHandlers
      .getCardManifest(request('daoyuan-embed-session-development'));

    expect(embedResponse.status).toBe(401);
    expect(cardManifestRuntime.readActor).not.toHaveBeenCalled();
    expect(cardManifestRuntime.readView).not.toHaveBeenCalled();

    const primaryResponse = await workshopCardManifestAdminHttpHandlers
      .getCardManifest(request('daoyuan-session-development'));

    expect(primaryResponse.status).toBe(404);
    expect(cardManifestRuntime.readActor).toHaveBeenCalledOnce();
    expect(cardManifestRuntime.readView).toHaveBeenCalledOnce();
  });
});
