import { describe, expect, it, vi } from 'vitest';
import { createConsumerPreviewAuthorizer } from './consumer-preview-access';
import type { ArtifactConsumerAuthenticationResult } from '@daoyuan/registry/server/artifact-consumer-auth';
import type { WorkshopAccessResult } from '@daoyuan/workshop-governance/access/server';

const resource = { method: 'GET', canonicalPath: '/workshop/api/registry/opening-directory' } as const;
const request = new Request(`https://daoyuan.example${resource.canonicalPath}`);
function fixture(access: WorkshopAccessResult, authentication: ArtifactConsumerAuthenticationResult) {
  const authenticate = vi.fn(async () => authentication);
  const admit = vi.fn(async () => ({ allowed: true as const }));
  return { authenticate, admit, authorize: createConsumerPreviewAuthorizer({ readAccess: async () => access, authenticate, admitSiteRequest: admit }) };
}

const session = {
  principal: { provider: 'discord' as const, subject: '123456789012345678' },
  identitySnapshot: { username: 'fixture', displayName: 'Fixture', avatarHash: null },
  issuedAt: 1_722_000_000,
};

describe('preview consumer authorization', () => {
  it.each(['cookie', 'dpop'] as const)('admits verified %s with the shared site quota', async transport => {
    const source = fixture(transport === 'cookie' ? { kind: 'allowed', source: 'access-flag', session } : { kind: 'unauthenticated' },
      { kind: 'authenticated', principal: { identifier: 'count-id', subject: 'consumer', transport } });
    await expect(source.authorize(request, resource, {})).resolves.toEqual({ kind: 'allowed' });
    expect(source.admit).toHaveBeenCalledWith('consumer', {});
  });
  it.each(['denied', 'unavailable'] as const)('preserves Cookie flag %s even when a DPoP credential is also offered', async kind => {
    const source = fixture(kind === 'denied' ? { kind } : { kind, reason: 'flags' },
      { kind: 'authenticated', principal: { identifier: 'count-id', subject: 'consumer', transport: 'dpop' } });
    expect((await source.authorize(request, resource, {})).kind).toBe(kind);
    expect(source.authenticate).not.toHaveBeenCalled();
    expect(source.admit).not.toHaveBeenCalled();
  });
  it('rejects anonymous and invalid proofs before quota or content access', async () => {
    const source = fixture({ kind: 'unauthenticated' }, { kind: 'unauthenticated' });
    await expect(source.authorize(request, resource, {})).resolves.toEqual({ kind: 'unauthenticated' });
    expect(source.admit).not.toHaveBeenCalled();
  });
  it('authenticates with the Cookie the access gate verified instead of reading it again', async () => {
    const allowed = fixture({ kind: 'allowed', source: 'access-flag', session },
      { kind: 'authenticated', principal: { identifier: 'count-id', subject: 'consumer', transport: 'cookie' } });
    await allowed.authorize(request, resource, {});
    expect(allowed.authenticate).toHaveBeenCalledWith(request, resource, {}, session);

    const anonymous = fixture({ kind: 'unauthenticated' }, { kind: 'unauthenticated' });
    await anonymous.authorize(request, resource, {});
    expect(anonymous.authenticate).toHaveBeenCalledWith(request, resource, {}, null);

    const development = fixture({ kind: 'allowed', source: 'development' }, { kind: 'unauthenticated' });
    await development.authorize(request, resource, {});
    expect(development.authenticate).toHaveBeenCalledWith(request, resource, {}, undefined);
  });
  it('returns the shared rate limit without minting a download', async () => {
    const authorize = createConsumerPreviewAuthorizer({
      readAccess: async () => ({ kind: 'unauthenticated' }),
      authenticate: async () => ({ kind: 'authenticated', principal: { identifier: 'count-id', subject: 'consumer', transport: 'dpop' } }),
      admitSiteRequest: async () => ({ allowed: false, retryAfterSeconds: 30 }),
    });
    await expect(authorize(request, resource, {})).resolves.toEqual({ kind: 'limited', retryAfterSeconds: 30 });
  });
});
