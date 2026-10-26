import { beforeEach, describe, expect, it, vi } from 'vitest';

const presigner = vi.hoisted(() => ({
  create: vi.fn(),
  signGet: vi.fn<(pathname: string, validUntilMs: number) => Promise<Request>>(),
}));

vi.mock('@daoyuan/blob/workshop/server/r2-presigner', () => ({
  createWorkshopR2Presigner: presigner.create,
}));

import { createWorkshopPrivateArtifactSigner } from './artifact-signer';

const accountId = 'a'.repeat(32);
const pathname =
  'packages/018f0000-0000-7000-8000-000000000001/releases/1.2.3/artifact.dymod';
const issuedAtMs = Date.parse('2026-07-24T12:00:00.000Z');
const validUntilMs = issuedAtMs + 300_000;
const privateObjectOrigin = `https://${accountId}.r2.cloudflarestorage.com`;
const objectUrl = `${privateObjectOrigin}/daoyuan-workshop-preview-private/${pathname}`;
const capabilityUrl =
  `${objectUrl}?X-Amz-Expires=300&X-Amz-Signature=${'b'.repeat(64)}`;
const environment = Object.freeze({
  DAOYUAN_ENVIRONMENT: 'preview',
  DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: 'https://workshop-assets.example',
  DAOYUAN_WORKSHOP_R2_ACCOUNT_ID: accountId,
  DAOYUAN_WORKSHOP_R2_ACCESS_KEY_ID: 'signer-test-access-key',
  DAOYUAN_WORKSHOP_R2_SECRET_ACCESS_KEY: 'signer-test-secret-key',
});

function signer(now = issuedAtMs) {
  return createWorkshopPrivateArtifactSigner(environment, () => now);
}

function presignedRequest(url: string): Request {
  // The signer reads only the signed URL; a plain object keeps URL edge cases intact.
  return { url } as Request;
}

beforeEach(() => {
  presigner.create.mockReset();
  presigner.signGet.mockReset();
  presigner.create.mockReturnValue({ signGet: presigner.signGet });
  presigner.signGet.mockResolvedValue(presignedRequest(capabilityUrl));
});

describe('Cloudflare private artifact signer', () => {
  it('binds one exact pathname, GET-only signing, and a fixed 300 second expiry', async () => {
    await expect(signer()({ pathname, issuedAtMs })).resolves.toEqual({
      url: capabilityUrl,
      validUntil: new Date(validUntilMs).toISOString(),
    });
    expect(presigner.create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      environment: 'preview',
      accountId,
      privateBucketName: 'daoyuan-workshop-preview-private',
    }));
    expect(presigner.signGet).toHaveBeenCalledExactlyOnceWith(pathname, validUntilMs);
  });

  it.each([
    ['a release document', 'packages/018f0000-0000-7000-8000-000000000001/releases/1.2.3/release-document.json'],
    ['a traversal', 'packages/018f0000-0000-7000-8000-000000000001/releases/1.2.3/../artifact.dymod'],
    ['a package prefix', 'packages/018f0000-0000-7000-8000-000000000001/'],
    ['an absolute path', `/${pathname}`],
  ])('rejects %s before signing', async (_label, requested) => {
    await expect(signer()({ pathname: requested, issuedAtMs })).rejects.toThrow();
    expect(presigner.signGet).not.toHaveBeenCalled();
  });

  it('signs only within five seconds of the request time', async () => {
    for (const skew of [-5_000, 5_000]) {
      await expect(signer(issuedAtMs + skew)({ pathname, issuedAtMs })).resolves
        .toMatchObject({ url: capabilityUrl });
    }
    for (const skew of [-5_001, 5_001]) {
      await expect(signer(issuedAtMs + skew)({ pathname, issuedAtMs })).rejects
        .toThrow('stale');
    }
    for (const invalid of [-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
      await expect(signer()({ pathname, issuedAtMs: invalid })).rejects.toThrow('stale');
    }
    expect(presigner.signGet).toHaveBeenCalledTimes(2);
  });

  it.each([
    [
      'another artifact',
      `${privateObjectOrigin}/daoyuan-workshop-preview-private/packages/018f0000-0000-7000-8000-000000000002/releases/1.2.3/artifact.dymod?X-Amz-Signature=signature`,
    ],
    [
      'a widened package prefix',
      `${privateObjectOrigin}/daoyuan-workshop-preview-private/packages/?X-Amz-Signature=signature`,
    ],
    ['an unsigned object URL', objectUrl],
  ])('rejects a capability for %s as inexact', async (_label, url) => {
    presigner.signGet.mockResolvedValue(presignedRequest(url));

    await expect(signer()({ pathname, issuedAtMs })).rejects.toThrow('exact artifact');
  });

  it.each([
    ['plain HTTP', capabilityUrl.replace('https:', 'http:')],
    ['embedded credentials', capabilityUrl.replace('https://', 'https://user:secret@')],
    ['a fragment', `${capabilityUrl}#leak`],
    ['an unparseable URL', 'not a url'],
  ])('rejects a malformed capability with %s', async (_label, url) => {
    presigner.signGet.mockResolvedValue(presignedRequest(url));

    await expect(signer()({ pathname, issuedAtMs })).rejects.toThrow();
  });
});
