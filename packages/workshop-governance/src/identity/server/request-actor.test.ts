import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import { readWorkshopFailurePhase } from '@daoyuan/workshop-observability/server/failure-phase';
import {
  createDiscordSessionToken,
  readRequestSession,
} from '@daoyuan/auth/session/server';
import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  type VerifiedAuthSession,
} from '@daoyuan/auth/contracts';
import {
  AuthSessionConfigurationError,
  readAuthSessionRuntimeConfig,
} from '@daoyuan/auth/session/config';
import {
  authenticateDpopConsumerRequest,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
} from '@daoyuan/auth/server/dpop-consumer';
import { describe, expect, it, vi } from 'vitest';
import { ENVIRONMENT, MemoryReplayPort, NOW, createRequest } from '@daoyuan/auth/testing/dpop-consumer-request';

import { WorkshopIdentityKeyIndependenceError } from './key-invariants';
import {
  WorkshopIdentityKeyConfigurationError,
  type WorkshopIdentityKeyConfig,
  WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES,
} from './config';
import type {
  WorkshopExistingActorOutcome,
  WorkshopIdentityMutationOutcome,
  WorkshopIdentityService,
  WorkshopReadOnlyActorOutcome,
} from './profile-service';
import {
  commitWorkshopProfileMutation,
  type WorkshopExistingProfileCallback,
  type WorkshopProfileMutation,
  type WorkshopReadOnlyProfileCallback,
} from './profile-persistence';
import type { WorkshopOperatorActors } from './operator-profile';
import {
  createWorkshopRequestIdentity,
  rejectMissingWorkshopActor,
  runCommittedWorkshopMutation,
} from './request-actor';
import {
  hasWorkshopPrimarySession,
  hasWorkshopSession,
  readWorkshopSessionKey,
} from './read-only-identity';
import { runPromise } from '@daoyuan/effect-kit/run';

vi.mock('@daoyuan/auth/session/server', { spy: true });

const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789abc',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const sessionSecret = Buffer.alloc(32, 4);
const sessionIssuedAt = new Date('2026-07-20T08:00:00.000Z');
const sessionVerifiedAt = new Date('2026-07-20T08:01:00.000Z');
const sessionIssuedAtEpochSeconds = Math.floor(sessionIssuedAt.getTime() / 1_000);
/** The clock every request's session is verified against, a minute after it was issued. */
const now = () => sessionVerifiedAt;

function environment(
  lookupSecret = Buffer.alloc(32, 1),
): Readonly<Record<string, string>> {
  return {
    DAOYUAN_ENVIRONMENT: 'development',
    DAOYUAN_AUTH_SESSION_SECRET: sessionSecret.toString('base64'),
    [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring]: JSON.stringify({
      schemaVersion: 1,
      data: {
        active: { keyVersion: 2, key: lookupSecret.toString('base64') },
        retained: [{ keyVersion: 1, key: Buffer.alloc(32, 2).toString('base64') }],
      },
    }),
    [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.publisherKey]: JSON.stringify({
      schemaVersion: 1,
      data: { keyVersion: 3, key: Buffer.alloc(32, 3).toString('base64') },
    }),
  };
}

async function tokenFor(
  environmentValues: Readonly<Record<string, string>>,
  identity: Readonly<{
    id: string;
    username: string;
    displayName: string;
  }> = {
    id: '123456789012345678',
    username: 'snow',
    displayName: 'Snow',
  },
) {
  return createDiscordSessionToken({
    ...identity,
    avatarHash: null,
  }, readAuthSessionRuntimeConfig(environmentValues), DAOYUAN_WIKI_LEGAL_VERSION, sessionIssuedAt);
}

function createFakeService() {
  const readActor = vi.fn(async (
    _session: VerifiedAuthSession,
    _config: WorkshopIdentityKeyConfig,
  ) => actor);
  let mutationCallCount = 0;
  let readOnlyActorCallCount = 0;
  let existingActorCallCount = 0;
  let existingActorSession: VerifiedAuthSession | undefined;
  let existingActorConfig: WorkshopIdentityKeyConfig | undefined;
  let existingActorCallback: unknown;
  const service: WorkshopIdentityService<object> = {
    readActor,
    async withReadOnlyActor<Result>(
      _verifiedSession: VerifiedAuthSession,
      _identityConfig: WorkshopIdentityKeyConfig,
      callback: WorkshopReadOnlyProfileCallback<object, Result>,
    ): Promise<WorkshopReadOnlyActorOutcome<Result>> {
      readOnlyActorCallCount += 1;
      return {
        actor,
        result: await callback(actor, {}, new AbortController().signal),
      };
    },
    async withExistingActor<Result>(
      verifiedSession: VerifiedAuthSession,
      identityConfig: WorkshopIdentityKeyConfig,
      callback: WorkshopExistingProfileCallback<object, Result>,
    ): Promise<WorkshopExistingActorOutcome<Result>> {
      existingActorCallCount += 1;
      existingActorSession = verifiedSession;
      existingActorConfig = identityConfig;
      existingActorCallback = callback;
      return {
        actor,
        created: false,
        lookupKeyRotated: false,
        result: await callback(actor, {}),
      };
    },
    async withMutationActor<Result>(
      _session: VerifiedAuthSession,
      _config: WorkshopIdentityKeyConfig,
      mutation: WorkshopProfileMutation<object, Result>,
    ): Promise<WorkshopIdentityMutationOutcome<Result>> {
      mutationCallCount += 1;
      const decision = await mutation(actor, {});
      if (decision.status === 'rollback') throw decision.error;
      return {
        actor,
        created: false,
        lookupKeyRotated: false,
        result: decision.value,
      };
    },
    async withCallerLockedMutationActor() {
      throw new Error('Caller-locked mutation identity must not be called');
    },
  };
  return {
    readActor,
    readOnlyActorCallCount: () => readOnlyActorCallCount,
    existingActorCallCount: () => existingActorCallCount,
    existingActorSession: () => existingActorSession,
    existingActorConfig: () => existingActorConfig,
    existingActorCallback: () => existingActorCallback,
    mutationCallCount: () => mutationCallCount,
    service,
  };
}

const PRIMARY_COOKIE = 'daoyuan-session-development';
const EMBED_COOKIE = 'daoyuan-embed-session-development';
const otherIdentity = { id: '987654321098765432', username: 'embed', displayName: 'Embed' };
const expectedSession: VerifiedAuthSession = {
  principal: { provider: 'discord', subject: '123456789012345678' },
  identitySnapshot: { username: 'snow', displayName: 'Snow', avatarHash: null },
  issuedAt: sessionIssuedAtEpochSeconds,
};

function cookieRequest(cookie: string) {
  return new Request('http://127.0.0.1:3001/workshop', { headers: { Cookie: cookie } });
}

async function signedInRequest(cookieName: string = PRIMARY_COOKIE) {
  const env = environment();
  const { token } = await tokenFor(env);
  return { env, request: cookieRequest(`${cookieName}=${token}`) };
}

function composedIdentity(clock = now) {
  const fake = createFakeService();
  return { fake, identity: createWorkshopRequestIdentity(fake.service, undefined, undefined, clock) };
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => { throw new Error('Expected the promise to reject'); },
    (failure: unknown) => failure,
  );
}

describe('Workshop request identity composition', () => {
  it('keeps primary-only document checks separate from the Workshop fallback order', async () => {
    const env = environment();
    const { token } = await tokenFor(env);
    const primaryRequest = cookieRequest(`${PRIMARY_COOKIE}=${token}`);
    const embedRequest = cookieRequest(`${EMBED_COOKIE}=${token}`);

    await expect(hasWorkshopPrimarySession(primaryRequest, env, now)).resolves.toBe(true);
    await expect(hasWorkshopPrimarySession(embedRequest, env, now)).resolves.toBe(false);
    await expect(hasWorkshopSession(primaryRequest, env, now)).resolves.toBe(true);
    await expect(hasWorkshopSession(embedRequest, env, now)).resolves.toBe(true);
  });

  it.each([
    ['the shared primary cookie', (snow: string) => `${PRIMARY_COOKIE}=${snow}`],
    ['an embed-only cookie', (snow: string) => `${EMBED_COOKIE}=${snow}`],
    ['a valid embed cookie behind a corrupt primary cookie',
      (snow: string) => `${PRIMARY_COOKIE}=corrupt; ${EMBED_COOKIE}=${snow}`],
    ['a valid primary account before a different valid embed account',
      (snow: string, other: string) => `${PRIMARY_COOKIE}=${snow}; ${EMBED_COOKIE}=${other}`],
  ])('reads the profile of %s and passes a minimal verified session onward', async (_case, cookie) => {
    const env = environment();
    const { token: snow } = await tokenFor(env);
    const { token: other } = await tokenFor(env, otherIdentity);
    const { fake, identity } = composedIdentity();

    await expect(identity.readActor(cookieRequest(cookie(snow, other)), env)).resolves.toEqual(actor);
    expect(fake.readActor).toHaveBeenCalledExactlyOnceWith(
      expectedSession,
      expect.objectContaining({
        discordSubjectLookup: expect.any(Object),
        publisher: expect.any(Object),
      }),
      expect.any(AbortSignal),
    );
  });

  it.each([PRIMARY_COOKIE, EMBED_COOKIE])(
    'passes an injected environment and the verified %s session to an existing actor callback',
    async (cookieName) => {
      const { env, request } = await signedInRequest(cookieName);
      const { fake, identity } = composedIdentity();
      const callback = vi.fn(async (resolvedActor: WorkshopActor) => resolvedActor.roles);

      await expect(identity.withExistingActor(request, callback, env)).resolves.toEqual({
        actor,
        created: false,
        lookupKeyRotated: false,
        result: [],
      });
      expect(callback).toHaveBeenCalledWith(actor, expect.any(Object));
      expect(fake.existingActorCallCount()).toBe(1);
      expect(fake.existingActorSession()).toEqual(expectedSession);
      expect(fake.existingActorConfig()).toMatchObject({
        discordSubjectLookup: {
          active: { keyVersion: 2 },
          retained: [{ keyVersion: 1 }],
        },
        publisher: { keyVersion: 3 },
      });
      expect(fake.existingActorCallback()).toBe(callback);
      expect(fake.mutationCallCount()).toBe(0);
    },
  );

  it('routes verified GET composition through the read-only actor path', async () => {
    const { env, request } = await signedInRequest();
    const { fake, identity } = composedIdentity();
    const callback = vi.fn(async () => 'read-result');

    await expect(identity.withReadOnlyActor(request, callback, env))
      .resolves.toEqual({ actor, result: 'read-result' });
    expect(callback).toHaveBeenCalledWith(actor, expect.any(Object), expect.any(AbortSignal));
    expect(fake.readOnlyActorCallCount()).toBe(1);
    expect(fake.existingActorCallCount()).toBe(0);
    expect(fake.mutationCallCount()).toBe(0);
  });

  it.each(['primary', 'embed'] as const)(
    'shares one Dashboard cookie verification for the %s actor and session key',
    async (source) => {
      const env = environment();
      const primary = await tokenFor(env);
      const embed = await tokenFor(env, {
        id: '234567890123456789',
        username: 'embed',
        displayName: 'Embed',
      });
      const expected = source === 'primary' ? primary : embed;
      const request = cookieRequest([
        `${PRIMARY_COOKIE}=${source === 'primary' ? primary.token : 'invalid'}`,
        `${EMBED_COOKIE}=${embed.token}`,
      ].join('; '));
      const fake = createFakeService();
      const admit = vi.fn();
      const identity = createWorkshopRequestIdentity(fake.service, undefined, admit, now);
      vi.mocked(readRequestSession).mockClear();

      await expect(Promise.all([
        identity.withReadOnlyActor(request, async () => 'dashboard', env),
        readWorkshopSessionKey(request, env, now),
      ])).resolves.toEqual([{ actor, result: 'dashboard' }, expected.session.sessionKey]);
      expect(admit).toHaveBeenCalledExactlyOnceWith(
        request, { kind: 'discord', subject: expected.session.id }, env,
      );
      expect(readRequestSession).toHaveBeenCalledTimes(1);
    },
  );

  it('re-verifies the session and Workshop profile on every request read', async () => {
    const { env, request } = await signedInRequest(EMBED_COOKIE);
    const { fake, identity } = composedIdentity();

    await expect(identity.readActor(request.clone(), env)).resolves.toEqual(actor);
    await expect(identity.readActor(request.clone(), env)).resolves.toEqual(actor);
    expect(fake.readActor).toHaveBeenCalledTimes(2);
  });

  it('accepts a verified embed Cookie for high-risk mutations without accepting DPoP', async () => {
    const env = { ...environment(), ...ENVIRONMENT };
    const sessionConfig = readAuthSessionRuntimeConfig(env);
    const { token } = await tokenFor(env);
    // The Cookie and the reader credential are both checked at the credential's time.
    const { fake, identity } = composedIdentity(() => NOW);
    const embedRequest = cookieRequest(`${sessionConfig.embedCookieName}=${token}`);
    const dpopRequest = await createRequest({ path: '/workshop/api/registry/opening-directory' });
    // A real, currently valid reader credential must still never become an actor.
    await expect(runPromise(authenticateDpopConsumerRequest(dpopRequest, {
      policy: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
      tokenConfig: sessionConfig,
      publicOrigin: ENVIRONMENT.DAOYUAN_AUTH_ORIGIN,
      clock: { now: () => NOW },
      replay: new MemoryReplayPort(),
    }))).resolves.toMatchObject({ kind: 'authenticated' });
    await expect(identity.readActor(dpopRequest, env)).resolves.toBeNull();

    await expect(identity.withMutationActor(
      embedRequest,
      async () => commitWorkshopProfileMutation('updated'),
      env,
    )).resolves.toMatchObject({ result: 'updated' });
    await expect(identity.withMutationActor(
      dpopRequest,
      async () => commitWorkshopProfileMutation('must-not-run'),
      env,
    )).rejects.toMatchObject({ code: 'AUTHENTICATION_REQUIRED' });
    expect(fake.mutationCallCount()).toBe(1);
  });

  it('fails an unauthenticated mutation before reading Workshop identity keys', async () => {
    const { fake, identity } = composedIdentity();

    await expect(identity.withMutationActor(
      new Request('http://127.0.0.1:3001/workshop/api/drafts'),
      async () => commitWorkshopProfileMutation('unused'),
      {
        DAOYUAN_ENVIRONMENT: 'development',
        DAOYUAN_AUTH_SESSION_SECRET: sessionSecret.toString('base64'),
      },
    )).rejects.toMatchObject({ code: 'AUTHENTICATION_REQUIRED' });
    expect(fake.mutationCallCount()).toBe(0);
  });

  it('rejects session key reuse before touching profile persistence', async () => {
    const env = environment(sessionSecret);
    const { token } = await tokenFor(env);
    const { fake, identity } = composedIdentity();

    await expect(identity.readActor(cookieRequest(`${PRIMARY_COOKIE}=${token}`), env))
      .rejects.toBeInstanceOf(WorkshopIdentityKeyIndependenceError);
    expect(fake.readActor).not.toHaveBeenCalled();
  });

  it.each(['read', 'mutation'] as const)('fails closed before %s persistence when session configuration is invalid', async (operation) => {
    const { env, request } = await signedInRequest();
    const { fake, identity } = composedIdentity();
    const invalidEnvironment = { ...env, DAOYUAN_AUTH_SESSION_SECRET: 'invalid-session-secret' };

    const error = await rejectionOf(operation === 'read'
      ? identity.readActor(request, invalidEnvironment)
      : identity.withMutationActor(
        request, async () => commitWorkshopProfileMutation(null), invalidEnvironment,
      ));
    expect(error).toBeInstanceOf(AuthSessionConfigurationError);
    expect(readWorkshopFailurePhase(error)).toMatchObject({
      phase: 'identity_session',
      classification: 'configuration',
      code: 'AUTH_SESSION_CONFIGURATION_INVALID',
    });
    expect(fake.readActor).not.toHaveBeenCalled();
    expect(fake.mutationCallCount()).toBe(0);
  });

  it('fails closed when an authenticated request has no valid identity key config', async () => {
    const { env, request } = await signedInRequest();
    const { fake, identity } = composedIdentity();

    const error = await rejectionOf(identity.readActor(request, {
      DAOYUAN_ENVIRONMENT: env.DAOYUAN_ENVIRONMENT,
      DAOYUAN_AUTH_SESSION_SECRET: env.DAOYUAN_AUTH_SESSION_SECRET,
    }));
    expect(error).toBeInstanceOf(WorkshopIdentityKeyConfigurationError);
    expect(readWorkshopFailurePhase(error)).toMatchObject({
      phase: 'identity_configuration',
      classification: 'configuration',
      code: 'WORKSHOP_IDENTITY_KEY_CONFIGURATION_INVALID',
    });
    expect(fake.readActor).not.toHaveBeenCalled();
  });
});

const denials = { authenticationRequired: 'Sign in first', forbidden: 'Not allowed' };

describe('Workshop operator request identity composition', () => {
  const operatorToken = 'b3BlcmF0b3ItdG9rZW4tZm9yLXByZXZpZXctMDEyMzQ1Njc4OQ';
  const operatorActor: WorkshopActor = { ...actor, roles: ['admin'] };

  function operatorEnvironment() {
    return {
      ...environment(),
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
      DAOYUAN_WORKSHOP_OPERATOR_TOKEN: operatorToken,
      DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID: actor.profileId,
    };
  }

  function fakeOperators() {
    const profileIds: string[] = [];
    async function runMutation<Result>(
      profileId: string,
      mutation: WorkshopProfileMutation<object, Result>,
    ) {
      profileIds.push(profileId);
      const decision = await mutation(operatorActor, {});
      if (decision.status === 'rollback') throw decision.error;
      return { actor: operatorActor, created: false, lookupKeyRotated: false, result: decision.value };
    }
    const operators: WorkshopOperatorActors<object> = {
      async readActor(profileId) {
        profileIds.push(profileId);
        return operatorActor;
      },
      async withReadOnlyActor(profileId, callback) {
        profileIds.push(profileId);
        return { actor: operatorActor, result: await callback(operatorActor, {}, new AbortController().signal) };
      },
      async withExistingActor(profileId, callback) {
        profileIds.push(profileId);
        return {
          actor: operatorActor,
          created: false,
          lookupKeyRotated: false,
          result: await callback(operatorActor, {}),
        };
      },
      withMutationActor: runMutation,
      withCallerLockedMutationActor: runMutation,
    };
    return { operators, profileIds };
  }

  async function requestWith(authorization: string | null) {
    const { token } = await tokenFor(operatorEnvironment());
    const headers = new Headers({ Cookie: `${PRIMARY_COOKIE}=${token}` });
    if (authorization !== null) headers.set('Authorization', authorization);
    return new Request('http://127.0.0.1:3001/workshop/api/drafts', { method: 'POST', headers });
  }

  it('resolves every request method through the configured operator Profile', async () => {
    const fake = createFakeService();
    const { operators, profileIds } = fakeOperators();
    const identity = createWorkshopRequestIdentity(fake.service, operators, undefined, now);
    const request = await requestWith(`Bearer ${operatorToken}`);
    const env = operatorEnvironment();

    await expect(identity.readActor(request, env)).resolves.toEqual(operatorActor);
    await expect(identity.withReadOnlyActor(request, async () => 'read', env))
      .resolves.toEqual({ actor: operatorActor, result: 'read' });
    await expect(identity.withExistingActor(request, async () => 'existing', env))
      .resolves.toMatchObject({ actor: operatorActor, result: 'existing' });
    await expect(runCommittedWorkshopMutation(identity, request, async (resolved) => resolved.roles, env))
      .resolves.toEqual(['admin']);
    await expect(identity.withCallerLockedMutationActor(
      request, async () => commitWorkshopProfileMutation('locked'), env,
    )).resolves.toMatchObject({ result: 'locked' });

    expect(profileIds).toEqual(Array(5).fill(actor.profileId));
    expect(fake.readActor).not.toHaveBeenCalled();
    expect(fake.readOnlyActorCallCount()).toBe(0);
    expect(fake.existingActorCallCount()).toBe(0);
    expect(fake.mutationCallCount()).toBe(0);
  });

  it('requires authentication for an unverified Bearer token without reading its session', async () => {
    const fake = createFakeService();
    const { operators, profileIds } = fakeOperators();
    const identity = createWorkshopRequestIdentity(fake.service, operators, undefined, now);
    const request = await requestWith(`Bearer ${'x'.repeat(operatorToken.length)}`);
    const env = operatorEnvironment();

    await expect(identity.readActor(request, env))
      .rejects.toMatchObject({ code: 'AUTHENTICATION_REQUIRED' });
    await expect(identity.withMutationActor(
      request, async () => commitWorkshopProfileMutation('unused'), env,
    )).rejects.toMatchObject({ code: 'AUTHENTICATION_REQUIRED' });
    await expect(rejectMissingWorkshopActor(
      request, denials, env,
    )).rejects.toMatchObject({ code: 'AUTHENTICATION_REQUIRED' });
    expect(profileIds).toEqual([]);
    expect(fake.readActor).not.toHaveBeenCalled();
    expect(fake.mutationCallCount()).toBe(0);
  });

  it('keeps the session path for requests without a Bearer token', async () => {
    const fake = createFakeService();
    const { operators, profileIds } = fakeOperators();
    const identity = createWorkshopRequestIdentity(fake.service, operators, undefined, now);

    await expect(identity.readActor(await requestWith(null), operatorEnvironment()))
      .resolves.toEqual(actor);
    expect(fake.readActor).toHaveBeenCalledOnce();
    expect(profileIds).toEqual([]);
  });

  it('refuses a verified operator token on an identity composed without operator actors', async () => {
    const fake = createFakeService();
    const identity = createWorkshopRequestIdentity(fake.service, undefined, undefined, now);

    await expect(identity.readActor(await requestWith(`Bearer ${operatorToken}`), operatorEnvironment()))
      .rejects.toMatchObject({ code: 'AUTHENTICATION_REQUIRED' });
    expect(fake.readActor).not.toHaveBeenCalled();
  });

  it('forbids a verified operator token that resolved no usable actor', async () => {
    await expect(rejectMissingWorkshopActor(
      await requestWith(`Bearer ${operatorToken}`),
      denials,
      operatorEnvironment(),
      async () => false,
    )).rejects.toMatchObject({ code: 'FORBIDDEN', message: denials.forbidden });
  });
});

describe('Workshop request actor helpers', () => {
  const request = new Request('https://daoyuan.example/workshop/api/example');
  const transaction = Object.freeze({ name: 'transaction' });

  function mutationIdentity() {
    const decisions: unknown[] = [];
    return {
      decisions,
      identity: {
        async withMutationActor<Result>(
          _request: Request,
          mutation: WorkshopProfileMutation<typeof transaction, Result>,
        ): Promise<WorkshopIdentityMutationOutcome<Result>> {
          const decision = await mutation(actor, transaction);
          decisions.push(decision);
          if (decision.status !== 'commit') throw decision.error;
          return { actor, created: false, lookupKeyRotated: false, result: decision.value };
        },
      },
    };
  }

  it('commits the mutation result and returns it', async () => {
    const { decisions, identity } = mutationIdentity();
    const mutation = vi.fn(async () => 'saved');

    await expect(runCommittedWorkshopMutation(identity, request, mutation))
      .resolves.toBe('saved');
    expect(mutation).toHaveBeenCalledWith(actor, transaction);
    expect(decisions).toEqual([{ status: 'commit', value: 'saved' }]);
  });

  it('commits nothing when the mutation throws', async () => {
    const { decisions, identity } = mutationIdentity();
    const failure = new Error('write failed');

    await expect(runCommittedWorkshopMutation(identity, request, async () => {
      throw failure;
    })).rejects.toBe(failure);
    expect(decisions).toEqual([]);
  });

  it('forbids a verified session and asks anyone else to sign in', async () => {
    await expect(rejectMissingWorkshopActor(request, denials, {}, async () => true))
      .rejects.toMatchObject({ code: 'FORBIDDEN', message: denials.forbidden });
    await expect(rejectMissingWorkshopActor(request, denials, {}, async () => false))
      .rejects.toMatchObject({ code: 'AUTHENTICATION_REQUIRED', message: denials.authenticationRequired });
  });
});
