import { describe, expect, it, vi } from 'vitest';

import {
  ARTIFACT_DOWNLOAD_CAPABILITY_TTL_MS,
  createPrivateArtifactSigner,
  type PrivateArtifactSignerOperations,
} from '@/platform/providers/vercel/artifact-signer';

const pathname =
  'packages/018f0000-0000-7000-8000-000000000001/releases/1.2.3/artifact.dymod';
const issuedAtMs = Date.parse('2026-07-24T12:00:00.000Z');
const validUntil = issuedAtMs + ARTIFACT_DOWNLOAD_CAPABILITY_TTL_MS;
const capabilityUrl = `https://private.example/${pathname}?token=capability`;

function createOperations(overrides: Partial<PrivateArtifactSignerOperations> = {}) {
  const issueSignedToken = vi.fn(async () => ({
    delegationToken: 'delegation',
    clientSigningToken: 'client-signing',
    validUntil,
  }));
  const presignUrl = vi.fn(async () => ({ presignedUrl: capabilityUrl }));
  return {
    operations: {
      issueSignedToken,
      presignUrl,
      ...overrides,
    } satisfies PrivateArtifactSignerOperations,
    issueSignedToken,
    presignUrl,
  };
}

describe('private artifact signer', () => {
  it('binds one exact pathname, GET-only operation, and fixed 300 second expiry', async () => {
    const fixture = createOperations();
    const signer = createPrivateArtifactSigner({
      token: 'private-store-token',
      now: () => issuedAtMs,
      operations: fixture.operations,
    });

    await expect(signer({ pathname, issuedAtMs })).resolves.toEqual({
      url: capabilityUrl,
      validUntil: new Date(validUntil).toISOString(),
    });
    expect(fixture.issueSignedToken).toHaveBeenCalledWith({
      pathname,
      operations: ['get'],
      validUntil,
      token: 'private-store-token',
    });
    expect(fixture.presignUrl).toHaveBeenCalledWith({
      delegationToken: 'delegation',
      clientSigningToken: 'client-signing',
      validUntil,
    }, {
      access: 'private',
      operation: 'get',
      pathname,
      validUntil,
    });
  });

  it('rejects widened, stale, malformed, or provider-mismatched capabilities', async () => {
    const stale = createPrivateArtifactSigner({
      token: 'private-store-token',
      now: () => issuedAtMs + 5_001,
      operations: createOperations().operations,
    });
    await expect(stale({ pathname, issuedAtMs })).rejects.toThrow('stale');

    const wrongExpiry = createOperations({
      issueSignedToken: async () => ({
        delegationToken: 'delegation',
        clientSigningToken: 'client-signing',
        validUntil: validUntil + 1,
      }),
    });
    await expect(createPrivateArtifactSigner({
      token: 'private-store-token',
      now: () => issuedAtMs,
      operations: wrongExpiry.operations,
    })({ pathname, issuedAtMs })).rejects.toThrow('does not match requested scope');

    const wrongPath = createOperations({
      presignUrl: async () => ({
        presignedUrl: `https://private.example/packages/other/artifact.dymod?token=secret`,
      }),
    });
    await expect(createPrivateArtifactSigner({
      token: 'private-store-token',
      now: () => issuedAtMs,
      operations: wrongPath.operations,
    })({ pathname, issuedAtMs })).rejects.toThrow('exact artifact');

    const fragment = createOperations({
      presignUrl: async () => ({
        presignedUrl: `${capabilityUrl}#leak`,
      }),
    });
    await expect(createPrivateArtifactSigner({
      token: 'private-store-token',
      now: () => issuedAtMs,
      operations: fragment.operations,
    })({ pathname, issuedAtMs })).rejects.toThrow();
  });
});
