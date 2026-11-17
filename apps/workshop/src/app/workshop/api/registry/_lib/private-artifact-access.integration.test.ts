import { registryArtifactDownloadApiPath } from '@daoyuan/domain/registry/artifact-download';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import { parseAuthSessionRuntimeConfigSchema } from '@daoyuan/auth/session/config';
import { createDiscordSessionToken } from '@daoyuan/auth/session/server';
import { readVerifiedAuthSession } from '@daoyuan/auth/server/principal';
import { WIKI_APPLAUSE_CONSUMER_POLICY } from '@daoyuan/auth/server/dpop-consumer';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import createResponseStoreCdnCacheAdapter from '@vinext/cloudflare/cache/response-store-cdn.runtime';
import { getCdnCacheAdapter, setCdnCacheAdapter } from 'vinext/shims/cdn-cache';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { runCdnRoute } from '#test/vinext-cdn-admission';
import { createWorkshopAccessPolicy } from '@daoyuan/workshop-governance/access/server';
import { createWorkshopAccessProxy } from '@/platform/access/proxy';
import { artifactDownloadCapabilityResponseCodec } from '@daoyuan/domain/registry/artifact-download';

import {
  createArtifactConsumerAuthenticator,
} from '@daoyuan/registry/server/artifact-consumer-auth';
import {
  createArtifactConsumerDpopVerifier,
} from '@daoyuan/registry/server/artifact-consumer-dpop';
import {
  type ArtifactDownloadService,
} from '@daoyuan/registry/server/artifact-download-service';
import { ENVIRONMENT, MemoryReplayPort, NOW, createRequest } from '@daoyuan/auth/testing/dpop-consumer-request';

import { createWorkshopPrivateArtifactHttpHandlers } from './private-artifact-handler';

const { config } = await vi.importActual<{ config: { matcher: readonly string[] } }>(
  pathToFileURL(resolve(process.cwd(), 'src/proxy.ts')).href,
);
const packageId = `mod:pub_v1_${'a'.repeat(32)}.available`;
const version = '1.0.0';
const path = registryArtifactDownloadApiPath(packageId, version);
const environment = {
  ...ENVIRONMENT,
  DAOYUAN_ENVIRONMENT: 'preview',
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  CONSUMER_SUBJECT_HMAC_SECRET: Buffer.alloc(32, 7).toString('base64'),
};
const capability = {
  packageId, version,
  artifact: { sha256: 'b'.repeat(64), byteLength: 2_048, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE },
  signingKeyId: 'workshop-preview-v1',
  download: {
    url: 'https://private-workshop-store.example/artifact.dymod?token=secret',
    validUntil: new Date(NOW.getTime() + 300_000).toISOString(),
  },
};
let previousAdapter: ReturnType<typeof getCdnCacheAdapter>;
beforeEach(() => {
  previousAdapter = getCdnCacheAdapter();
  setCdnCacheAdapter(createResponseStoreCdnCacheAdapter({}));
});
afterEach(() => { setCdnCacheAdapter(previousAdapter); });

function fixture(zoneEnabled = 'true') {
  const runtimeEnvironment = { ...environment, DAOYUAN_WORKSHOP_ZONE_ENABLED: zoneEnabled };
  const service: ArtifactDownloadService = {
    preflight: vi.fn(async () => capability),
    issue: vi.fn(async () => capability),
  };
  const admitSiteRequest = vi.fn(async () => ({ allowed: true as const }));
  const handlers = createWorkshopPrivateArtifactHttpHandlers({
    environment: runtimeEnvironment,
    authenticate: createArtifactConsumerAuthenticator({
      dpopVerifier: createArtifactConsumerDpopVerifier({
        environment: runtimeEnvironment, replay: new MemoryReplayPort(), clock: { now: () => NOW },
      }),
    }),
    admitSiteRequest, service,
  });
  const policy = createWorkshopAccessPolicy({
    readSession: readVerifiedAuthSession,
    accessProvider: { evaluate: async () => false },
  });
  const proxy = createWorkshopAccessProxy({
    environment: runtimeEnvironment,
    readAccess: (request) => policy(request, runtimeEnvironment),
  });
  return {
    service, admitSiteRequest,
    read: (request: Request) => runCdnRoute(request, {
      middleware: { config, proxy }, dynamic: 'force-dynamic',
      handler: (req) => handlers[req.method === 'HEAD' ? 'HEAD' : 'GET'](
        req, Promise.resolve({ packageId, version }),
      ),
    }),
  };
}

function expectPrivate(response: Response) {
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(response.headers.get('location')).toBeNull();
  expect(response.headers.get('cache-tag')).toBeNull();
}

describe('private artifact consumer through the deployed Proxy matcher', () => {
  it('issues one capability to a valid DPoP consumer without a Cookie, then rejects replay', async () => {
    const app = fixture();
    const request = await createRequest({ path });
    expect(request.headers.has('cookie')).toBe(false);

    const response = await app.read(request.clone());
    expect(response.status).toBe(200);
    expectPrivate(response);
    expect(artifactDownloadCapabilityResponseCodec.decode(await response.json()).data).toEqual(capability);

    const replay = await app.read(request.clone());
    expect(replay.status).toBe(401);
    expectPrivate(replay);
    expect(await replay.text()).not.toContain(capability.download.url);
    expect(app.service.issue).toHaveBeenCalledOnce();
  });

  it('admits a verified Cookie consumer without authoring access', async () => {
    const app = fixture();
    const sessionConfig = parseAuthSessionRuntimeConfigSchema(environment).config;
    if (!sessionConfig) throw new Error('Fixture session configuration is invalid');
    const { token } = await createDiscordSessionToken({
      id: '123456789012345678', username: 'consumer', displayName: 'Consumer', avatarHash: null,
    }, sessionConfig, DAOYUAN_WIKI_LEGAL_VERSION);
    const request = new Request(`https://workshop.internal${path}`, {
      headers: { Cookie: `${sessionConfig.primaryCookieName}=${token}` },
    });

    const response = await app.read(request);
    expect(response.status).toBe(200);
    expectPrivate(response);
    expect(artifactDownloadCapabilityResponseCodec.decode(await response.json()).data).toEqual(capability);
    const authoring = await app.read(new Request('https://workshop.internal/workshop/api/authoring/dashboard/packages', {
      headers: request.headers,
    }));
    expect(authoring.status).toBe(403);
    expectPrivate(authoring);
    expect(app.service.issue).toHaveBeenCalledOnce();
  });

  it.each(['missing', 'invalid-token', 'wrong-policy'] as const)(
    'denies %s credentials before private artifact authority', async (credentials) => {
      const app = fixture();
      const request = credentials === 'missing'
        ? new Request(`https://workshop.internal${path}`)
        : await createRequest({ path, ...(credentials === 'wrong-policy' ? { policy: WIKI_APPLAUSE_CONSUMER_POLICY } : {}) });
      if (credentials === 'invalid-token') request.headers.set('Authorization', 'DPoP invalid');
      const response = await app.read(request);
      expect(response.status).toBe(401);
      expectPrivate(response);
      // The handler supplies this policy even for authentication failures.
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
      expect(app.admitSiteRequest).not.toHaveBeenCalled();
      expect(app.service.issue).not.toHaveBeenCalled();
      expect(app.service.preflight).not.toHaveBeenCalled();
    },
  );

  it('keeps HEAD preflight method-bound and free of download capability issuance', async () => {
    const app = fixture();
    const invalid = await app.read(await createRequest({ path, method: 'HEAD', proofMethod: 'GET' }));
    expect(invalid.status).toBe(401);
    expect(app.service.preflight).not.toHaveBeenCalled();
    const response = await app.read(await createRequest({ path, method: 'HEAD' }));
    expect(response.status).toBe(200);
    expectPrivate(response);
    expect(response.headers.get('X-Daoyuan-Artifact-SHA256')).toBe(capability.artifact.sha256);
    expect(await response.text()).toBe('');
    expect(app.service.issue).not.toHaveBeenCalled();
  });

  it.each(['false', 'TRUE'])('fails closed for zone flag %s even with valid DPoP credentials', async (flag) => {
    const app = fixture(flag);
    const response = await app.read(await createRequest({ path }));
    expect(response.status).toBe(404);
    expectPrivate(response);
    expect(app.admitSiteRequest).not.toHaveBeenCalled();
    expect(app.service.issue).not.toHaveBeenCalled();
    expect(app.service.preflight).not.toHaveBeenCalled();
  });
});
