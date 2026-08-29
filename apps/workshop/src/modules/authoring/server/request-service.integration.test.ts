import { WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES } from '@/modules/identity/server';
import { WORKSHOP_PACKAGE_TITLE_MAX_LENGTH } from '@/modules/content/domain';
import {
  commitWorkshopProfileMutation,
  createDrizzleProfilePersistence,
  createWorkshopIdentityService,
  createWorkshopRequestIdentity,
} from '@/modules/identity/server';
import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { createDiscordSessionToken } from '@daoyuan/auth/session/server';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';

import { createWorkshopPackageDraft } from './package-create';
import { createWorkshopDraftEntry } from './section-mutations';

const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789abd';
const workItemId = '01890d57-02d8-7cc1-98a1-123456789abe';
const draftId = '01890d57-02d8-7cc1-98a1-123456789abf';
const entryRecordId = '01890d57-02d8-7cc1-98a1-123456789ac0';
const clientRequestId = '01890d57-02d8-7cc1-98a1-123456789ac1';

function environment(): Readonly<Record<string, string>> {
  return {
    VERCEL_ENV: 'development',
    DAOYUAN_AUTH_SESSION_SECRET: Buffer.alloc(32, 4).toString('base64'),
    [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring]: JSON.stringify({
      schemaVersion: 1,
      data: {
        active: { keyVersion: 2, key: Buffer.alloc(32, 1).toString('base64') },
        retained: [{ keyVersion: 1, key: Buffer.alloc(32, 2).toString('base64') }],
      },
    }),
    [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.publisherKey]: JSON.stringify({
      schemaVersion: 1,
      data: { keyVersion: 3, key: Buffer.alloc(32, 3).toString('base64') },
    }),
  };
}

let testDatabase: WorkshopPGliteTestDatabase;

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
});

afterEach(async () => {
  await testDatabase.close();
});

async function tableCount(table: string): Promise<number> {
  const result = await testDatabase.database.query<{ count: number }>(
    `select count(*)::int as count from ${table}`,
  );
  return Number(result.rows[0]?.count ?? 0);
}

async function createRequest(cookieName = 'daoyuan-session-development') {
  const environmentValues = environment();
  const { token } = await createDiscordSessionToken({
    id: '123456789012345678',
    username: 'snow',
    displayName: 'Snow',
    avatarHash: null,
  }, readAuthSessionRuntimeConfig(environmentValues), DAOYUAN_WIKI_LEGAL_VERSION);
  return new Request('https://daoyuan.example/workshop/api/authoring', {
    headers: { Cookie: `${cookieName}=${token}` },
  });
}

function createRequestService() {
  const profileIds = [profileId][Symbol.iterator]();
  const authoringIds = [
    packageRecordId,
    workItemId,
    draftId,
    entryRecordId,
  ][Symbol.iterator]();
  const identity = createWorkshopIdentityService(
    createDrizzleProfilePersistence(testDatabase.execute),
    () => profileIds.next().value ?? profileId,
    () => new Date('2026-07-18T08:00:00.000Z'),
  );
  const requestIdentity = createWorkshopRequestIdentity(identity);
  const generateAuthoringId = () => authoringIds.next().value ?? entryRecordId;
  return Object.freeze({
    async createMod(request: Request, command: Parameters<typeof createWorkshopPackageDraft>[3], environmentValues: Readonly<Record<string, string | undefined>>) {
      const outcome = await requestIdentity.withMutationActor(
        request,
        async (actor, transaction) => commitWorkshopProfileMutation(
          await createWorkshopPackageDraft(
            actor,
            transaction,
            'mod',
            command,
            generateAuthoringId,
          ),
        ),
        environmentValues,
      );
      return outcome.result;
    },
    async createEntry(request: Request, command: Parameters<typeof createWorkshopDraftEntry>[2], environmentValues: Readonly<Record<string, string | undefined>>) {
      const outcome = await requestIdentity.withMutationActor(
        request,
        async (actor, transaction) => commitWorkshopProfileMutation(
          await createWorkshopDraftEntry(actor, transaction, command, {
            generateEntryId: generateAuthoringId,
          }),
        ),
        environmentValues,
      );
      return outcome.result;
    },
  });
}

describe('authenticated Workshop authoring transaction composition', () => {
  it('commits profile, usage, package and first Draft as one mutation', async () => {
    const result = await createRequestService().createMod(
      await createRequest(),
      {
        schemaVersion: 1,
        data: { clientRequestId, displayName: 'Snow', slug: 'snow' },
      },
      environment(),
    );

    expect(result).toMatchObject({ packageRecordId, workItemId, draftId, revision: 0 });
    await expect(tableCount('workshop_publisher_profiles')).resolves.toBe(1);
    await expect(tableCount('workshop_profile_usage')).resolves.toBe(1);
    await expect(tableCount('workshop_packages')).resolves.toBe(1);
    await expect(tableCount('workshop_authoring_drafts')).resolves.toBe(1);
  });

  it('rejects an oversized title before creating a Workshop identity', async () => {
    await expect(createRequestService().createMod(
      await createRequest(),
      {
        schemaVersion: 1,
        data: {
          clientRequestId,
          displayName: 'x'.repeat(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH + 1),
          slug: 'snow',
        },
      },
      environment(),
    )).rejects.toMatchObject({ name: 'ZodError' });

    await expect(tableCount('workshop_publisher_profiles')).resolves.toBe(0);
    await expect(tableCount('workshop_profile_usage')).resolves.toBe(0);
    await expect(tableCount('workshop_packages')).resolves.toBe(0);
    await expect(tableCount('workshop_authoring_drafts')).resolves.toBe(0);
  });

  it('accepts a valid embed session through the same profile and authoring transaction', async () => {
    const result = await createRequestService().createMod(
      await createRequest('daoyuan-embed-session-development'),
      {
        schemaVersion: 1,
        data: { clientRequestId, displayName: 'Snow', slug: 'snow' },
      },
      environment(),
    );

    expect(result).toMatchObject({ packageRecordId, workItemId, draftId, revision: 0 });
    await expect(tableCount('workshop_publisher_profiles')).resolves.toBe(1);
    await expect(tableCount('workshop_profile_usage')).resolves.toBe(1);
    await expect(tableCount('workshop_packages')).resolves.toBe(1);
    await expect(tableCount('workshop_authoring_drafts')).resolves.toBe(1);
  });

  it('persists a server-generated entry identity with the Draft CAS', async () => {
    const authoring = createRequestService();
    const request = await createRequest();
    await authoring.createMod(
      request,
      {
        schemaVersion: 1,
        data: { clientRequestId, displayName: 'Snow', slug: 'snow' },
      },
      environment(),
    );

    const created = await authoring.createEntry(request, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        type: 'worldbook',
        label: 'Lore',
      },
    }, environment());
    expect(created).toMatchObject({
      entryId: `entry_${entryRecordId}`,
      revision: 1,
    });
    await expect(tableCount('workshop_package_entry_identities')).resolves.toBe(1);
    const result = await testDatabase.database.query<{
      revision: bigint;
      worldbook_order: unknown;
      entry_slice_count: number;
    }>(`
      select draft.revision,
        ordering.value_envelope #> '{data,value,worldbookOrder}' as worldbook_order,
        (
          select count(*)::int
          from workshop_authoring_draft_slices entry_slice
          where entry_slice.draft_id = draft.draft_id
            and entry_slice.kind = 'entry'
        ) as entry_slice_count
      from workshop_authoring_drafts draft
      join workshop_authoring_draft_slices ordering
        on ordering.draft_id = draft.draft_id
        and ordering.kind = 'ordering'
        and ordering.item_key = ''
      where draft.draft_id = $1
    `, [draftId], { rowMode: 'object' });
    expect(Number(result.rows[0]?.revision)).toBe(1);
    expect(result.rows[0]?.worldbook_order).toEqual([`entry_${entryRecordId}`]);
    expect(result.rows[0]?.entry_slice_count).toBe(1);
  });
});
