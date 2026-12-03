import { describe, expect, it, vi } from 'vitest';

import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { createDiscordSessionToken } from '@daoyuan/auth/session/server';
import {
  WorkshopIdentityError,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';

import {
  createWorkshopAdministrationNavigationRead,
  type WorkshopAdministrationNavigationReaders,
} from './navigation';

type Transaction = Readonly<{ name: 'transaction' }>;

const transaction: Transaction = { name: 'transaction' };
const request = new Request('https://daoyuan.example/workshop/api/admin/navigation');
const environment = Object.freeze({
  DAOYUAN_ENVIRONMENT: 'preview',
  DAOYUAN_AUTH_SESSION_SECRET: Buffer.alloc(32, 4).toString('base64'),
});
const now = new Date('2026-11-15T12:00:00.000Z');

function actor(roles: WorkshopActor['roles']): WorkshopActor {
  return {
    profileId: '019b1022-8a8e-7a86-96e8-3d458ac39601',
    publisherId: `pub_v1_${'a'.repeat(32)}`,
    status: 'active',
    roles: [...roles],
  };
}

function setup(viewer: WorkshopActor | null) {
  const readers = {
    countPendingReviews: vi.fn(async () => 7),
    countStalledCleanup: vi.fn(async () => 3),
    countFailedWikiRuns: vi.fn(async () => 2),
  } satisfies WorkshopAdministrationNavigationReaders<Transaction>;
  const read = createWorkshopAdministrationNavigationRead<Transaction>({
    identity: {
      withExistingActor: vi.fn(async (_request, callback) => viewer && ({
        actor: viewer,
        created: false as const,
        lookupKeyRotated: false,
        result: await callback(viewer, transaction),
      })),
    },
    readers,
    now: () => now,
  });
  return { read, readers };
}

describe('administration navigation read', () => {
  it('counts the review queue, stalled cleanup and failed Wiki runs for an administrator', async () => {
    const { read, readers } = setup(actor(['admin']));

    await expect(read(request, environment)).resolves.toEqual({
      access: 'administrator',
      destinations: ['review', 'packages', 'wiki', 'card-manifests', 'publishers', 'cleanup', 'notifications'],
      counts: { pendingReviews: 7, stalledCleanup: 3, failedWikiRuns: 2 },
    });
    expect(readers.countPendingReviews).toHaveBeenCalledWith(transaction, ['mod', 'dlc'], 100);
    expect(readers.countFailedWikiRuns).toHaveBeenCalledWith(transaction, now, 100);
    expect(readers.countStalledCleanup).toHaveBeenCalledWith(transaction, 'preview', now, 100);
  });

  it('counts the MOD queue and Wiki runs for a moderator and leaves cleanup uncounted', async () => {
    const { read, readers } = setup(actor(['moderator']));

    await expect(read(request, environment)).resolves.toMatchObject({
      access: 'reviewer',
      destinations: ['review', 'packages', 'wiki'],
      counts: { pendingReviews: 7, stalledCleanup: null, failedWikiRuns: 2 },
    });
    expect(readers.countPendingReviews).toHaveBeenCalledWith(transaction, ['mod'], 100);
    expect(readers.countStalledCleanup).not.toHaveBeenCalled();
  });

  it('reads no queue for a publisher without management access', async () => {
    const { read, readers } = setup(actor([]));

    await expect(read(request, environment)).resolves.toEqual({
      access: 'none',
      destinations: [],
      counts: { pendingReviews: null, stalledCleanup: null, failedWikiRuns: null },
    });
    expect(readers.countPendingReviews).not.toHaveBeenCalled();
    expect(readers.countFailedWikiRuns).not.toHaveBeenCalled();
  });

  it('requires a signed-in viewer', async () => {
    const { read } = setup(null);

    await expect(read(request, environment)).rejects.toMatchObject({
      constructor: WorkshopIdentityError,
      code: 'AUTHENTICATION_REQUIRED',
    });
  });

  it('returns empty navigation for a verified session without a Workshop profile', async () => {
    const { read } = setup(null);
    const config = readAuthSessionRuntimeConfig(environment);
    const { token } = await createDiscordSessionToken({
      id: '123456789012345678', username: 'snow', displayName: 'Snow', avatarHash: null,
    }, config, DAOYUAN_WIKI_LEGAL_VERSION);
    const signedIn = new Request(request, { headers: { cookie: `${config.primaryCookieName}=${token}` } });

    await expect(read(signedIn, environment)).resolves.toEqual({
      access: 'none',
      destinations: [],
      counts: { pendingReviews: null, stalledCleanup: null, failedWikiRuns: null },
    });
  });
});
