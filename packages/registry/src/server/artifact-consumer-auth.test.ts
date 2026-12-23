import { readVerifiedAuthSession } from '@daoyuan/auth/server/principal';
import {
  derivePseudonymousConsumerSubject,
} from '@daoyuan/auth/server/dpop-consumer';
import {
  AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
} from '@daoyuan/auth/session/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createArtifactConsumerAuthenticator,
  type ArtifactConsumerDpopVerifier,
  type ArtifactConsumerOperatorVerifier,
} from './artifact-consumer-auth';

vi.mock('@daoyuan/auth/server/principal', () => ({
  readVerifiedAuthSession: vi.fn(),
}));

const environment = Object.freeze({
  DAOYUAN_ENVIRONMENT: 'preview',
  CONSUMER_SUBJECT_HMAC_SECRET: Buffer.alloc(32, 7).toString('base64'),
});
const resource = Object.freeze({
  method: 'GET' as const,
  canonicalPath:
    `/workshop/api/registry/packages/${
      encodeURIComponent(`mod:pub_v1_${'a'.repeat(32)}.auth`)
    }/releases/1.0.0/artifact`,
});

function request(headers?: HeadersInit) {
  return new Request(`https://workshop.example${resource.canonicalPath}`, {
    headers,
  });
}

function verifiedSession(subject: string) {
  return {
    principal: { provider: 'discord' as const, subject },
    identitySnapshot: {
      username: 'fixture',
      displayName: 'Fixture',
      avatarHash: null,
    },
    issuedAt: 1_722_000_000,
  };
}

beforeEach(() => {
  vi.mocked(readVerifiedAuthSession).mockReset();
});

describe('artifact consumer authentication composition', () => {
  it('uses primary-with-embed Cookie authority before any DPoP transport', async () => {
    vi.mocked(readVerifiedAuthSession).mockResolvedValue(
      verifiedSession('stable-subject'),
    );
    const dpopVerifier = vi.fn<ArtifactConsumerDpopVerifier>(async () => ({
      kind: 'authenticated',
      subject: 'different-subject',
    }));
    const authenticate = createArtifactConsumerAuthenticator({ dpopVerifier });

    const result = await authenticate(request({
      Authorization: 'DPoP access-token',
      DPoP: 'proof',
    }), resource, environment);

    expect(result).toMatchObject({
      kind: 'authenticated',
      principal: { transport: 'cookie' },
    });
    expect(dpopVerifier).not.toHaveBeenCalled();
    expect(readVerifiedAuthSession).toHaveBeenCalledWith(
      expect.any(Request),
      environment,
      { sources: AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK },
    );
  });

  it('normalizes Cookie and DPoP forms of one policy subject to one identifier', async () => {
    vi.mocked(readVerifiedAuthSession).mockResolvedValueOnce(
      verifiedSession('stable-subject'),
    );
    const cookie = await createArtifactConsumerAuthenticator()(
      request(),
      resource,
      environment,
    );

    vi.mocked(readVerifiedAuthSession).mockResolvedValueOnce(null);
    const dpop = await createArtifactConsumerAuthenticator({
      dpopVerifier: async () => ({
        kind: 'authenticated',
        subject: derivePseudonymousConsumerSubject('stable-subject', {
          environment: 'preview',
          hmacSecret: Buffer.alloc(32, 7),
        }),
      }),
    })(
      request({
        Authorization: 'DPoP access-token',
        DPoP: 'proof',
      }),
      resource,
      environment,
    );

    expect(cookie).toMatchObject({ kind: 'authenticated' });
    expect(dpop).toMatchObject({ kind: 'authenticated' });
    if (cookie.kind !== 'authenticated' || dpop.kind !== 'authenticated') {
      throw new Error('Fixture authentication unexpectedly failed');
    }
    expect(cookie.principal.subject).toBe(dpop.principal.subject);
    expect(cookie.principal.subject).toBe(derivePseudonymousConsumerSubject('stable-subject', {
      environment: 'preview',
      hmacSecret: Buffer.alloc(32, 7),
    }));
    expect(cookie.principal.identifier).toBe(dpop.principal.identifier);
    // Count deduplication must continue to address the already deployed keyspace.
    expect(cookie.principal.identifier).toBe('8356e22f34f321868068e6dfe71de03b84f25ee422b94e38f0b1a14bad75eabf');
    expect(cookie.principal.transport).toBe('cookie');
    expect(dpop.principal.transport).toBe('dpop');
  });

  it('reuses a Cookie session the gate already verified without reading the Cookie again', async () => {
    const dpopVerifier = vi.fn<ArtifactConsumerDpopVerifier>(async () => ({ kind: 'unauthenticated' }));
    const authenticate = createArtifactConsumerAuthenticator({ dpopVerifier });

    const verified = await authenticate(request(), resource, environment, verifiedSession('stable-subject'));
    const absent = await authenticate(request({ Authorization: 'DPoP access-token', DPoP: 'proof' }), resource, environment, null);

    expect(verified).toMatchObject({
      kind: 'authenticated',
      principal: {
        transport: 'cookie',
        subject: derivePseudonymousConsumerSubject('stable-subject', {
          environment: 'preview',
          hmacSecret: Buffer.alloc(32, 7),
        }),
      },
    });
    expect(absent).toEqual({ kind: 'unauthenticated' });
    expect(dpopVerifier).toHaveBeenCalledOnce();
    expect(readVerifiedAuthSession).not.toHaveBeenCalled();
  });

  it('does not invoke the pending DPoP adapter unless credentials are present', async () => {
    vi.mocked(readVerifiedAuthSession).mockResolvedValue(null);
    const dpopVerifier = vi.fn<ArtifactConsumerDpopVerifier>();
    const result = await createArtifactConsumerAuthenticator({ dpopVerifier })(
      request(),
      resource,
      environment,
    );
    expect(result).toEqual({ kind: 'unauthenticated' });
    expect(dpopVerifier).not.toHaveBeenCalled();
  });

  it('fails unavailable when DPoP is carried without the shared verifier seam', async () => {
    vi.mocked(readVerifiedAuthSession).mockResolvedValue(null);
    await expect(createArtifactConsumerAuthenticator()(
      request({
        Authorization: 'DPoP access-token',
        DPoP: 'proof',
      }),
      resource,
      environment,
    )).resolves.toMatchObject({ kind: 'unavailable', cause: { reason: 'dpop_verifier_missing' } });
  });

  it('authenticates a verified operator Bearer as its own principal before Cookie or DPoP', async () => {
    vi.mocked(readVerifiedAuthSession).mockResolvedValue(verifiedSession('stable-subject'));
    const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';
    const verifyOperator = vi.fn<ArtifactConsumerOperatorVerifier>(() => ({
      kind: 'verified',
      consumerIdentity: `workshop-operator:${profileId}`,
    }));
    const dpopVerifier = vi.fn<ArtifactConsumerDpopVerifier>();
    const operatorRequest = request({ Authorization: 'Bearer operator-token' });
    const authenticate = createArtifactConsumerAuthenticator({ dpopVerifier, verifyOperator });

    const first = await authenticate(operatorRequest, resource, environment);
    const second = await authenticate(operatorRequest, resource, environment);
    const cookie = await createArtifactConsumerAuthenticator()(request(), resource, environment);

    expect(first).toMatchObject({ kind: 'authenticated', principal: { transport: 'operator' } });
    expect(second).toEqual(first);
    if (first.kind !== 'authenticated' || cookie.kind !== 'authenticated') {
      throw new Error('Fixture authentication unexpectedly failed');
    }
    expect(first.principal.identifier).not.toBe(cookie.principal.identifier);
    expect(verifyOperator).toHaveBeenCalledWith(operatorRequest, environment);
    expect(dpopVerifier).not.toHaveBeenCalled();
    expect(readVerifiedAuthSession).toHaveBeenCalledOnce();
  });

  it.each(['absent', 'rejected'] as const)(
    'continues with Cookie and DPoP when the operator Bearer is %s',
    async (kind) => {
      vi.mocked(readVerifiedAuthSession).mockResolvedValue(null);
      const dpopVerifier = vi.fn<ArtifactConsumerDpopVerifier>(async () => ({
        kind: 'unauthenticated',
      }));
      const result = await createArtifactConsumerAuthenticator({
        dpopVerifier,
        verifyOperator: () => ({ kind }),
      })(request({ Authorization: 'Bearer wrong-token' }), resource, environment);

      expect(result).toEqual({ kind: 'unauthenticated' });
      expect(readVerifiedAuthSession).toHaveBeenCalledOnce();
      expect(dpopVerifier).toHaveBeenCalledOnce();
    },
  );

  it('fails unavailable on Cookie authority, DPoP verifier, or subject-key errors', async () => {
    const sessionCause = new Error('session authority unavailable');
    const dpopCause = new Error('shared verifier unavailable');
    vi.mocked(readVerifiedAuthSession).mockRejectedValueOnce(
      sessionCause,
    );
    await expect(createArtifactConsumerAuthenticator()(
      request(),
      resource,
      environment,
    )).resolves.toEqual({ kind: 'unavailable', cause: sessionCause });

    vi.mocked(readVerifiedAuthSession).mockResolvedValueOnce(null);
    await expect(createArtifactConsumerAuthenticator({
      dpopVerifier: async () => {
        throw dpopCause;
      },
    })(
      request({ Authorization: 'DPoP access-token', DPoP: 'proof' }),
      resource,
      environment,
    )).resolves.toEqual({ kind: 'unavailable', cause: dpopCause });

    await expect(createArtifactConsumerAuthenticator()(
      request(),
      resource,
      { ...environment, CONSUMER_SUBJECT_HMAC_SECRET: 'invalid' },
    )).resolves.toMatchObject({ kind: 'unavailable', cause: { reason: 'subject_configuration_invalid' } });
  });
});
