import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createWorkshopPackageCreateHttpHandlers } from '@/app/workshop/api/authoring/_lib/package-create-handlers';
import { createWorkshopSectionMutationExecutor } from '@/app/workshop/api/authoring/_lib/section-mutation-executor';
import { createWorkshopQuickCharacterHttpHandler } from './quick-character-handler';
import { workshopCreatedPackageDraftHttpResponseSchemaV1 } from '@/app/workshop/api/authoring/_lib/http';
import { createWorkshopDraftSectionCommands } from '@daoyuan/editor/authoring/server/section-commands';
import { createdDraftEntrySchemaV1 } from '@daoyuan/editor/domain/entry-mutations';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { WORKSHOP_PACKAGE_TITLE_MAX_LENGTH } from '@daoyuan/domain/mod-content/primitives';
import {
  createDrizzleProfilePersistence,
  createWorkshopIdentityService,
} from '@daoyuan/workshop-governance/identity/server';
import {
  WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES,
} from '@daoyuan/workshop-governance/identity/server/config';
import {
  createWorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { createDiscordSessionToken } from '@daoyuan/auth/session/server';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { createWorkshopPGliteTestDatabase } from '@daoyuan/database/testing/workshop/pglite';

const origin = 'https://daoyuan.example';
const clientRequestId = '01890d57-02d8-7cc1-98a1-123456789ac1';
const environment = {
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  PUBLIC_SITE_ORIGIN: origin,
  DAOYUAN_ENVIRONMENT: 'development',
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

let testDatabase: WorkshopPGliteTestDatabase;
let sessionToken: string;

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  const { token } = await createDiscordSessionToken({
    id: '123456789012345678',
    username: 'snow',
    displayName: 'Snow',
    avatarHash: null,
  }, readAuthSessionRuntimeConfig(environment), DAOYUAN_WIKI_LEGAL_VERSION);
  sessionToken = token;
});

afterEach(async () => {
  await testDatabase.close();
});

function request(path: string, data: unknown, cookieName = 'daoyuan-session-development') {
  return new Request(`${origin}/workshop/api/authoring/${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: origin,
      'Sec-Fetch-Site': 'same-origin',
      Cookie: `${cookieName}=${sessionToken}`,
    },
    body: JSON.stringify({ schemaVersion: 1, additiveEnvelopeField: true, data }),
  });
}

function requestIdentity() {
  return createWorkshopRequestIdentity(createWorkshopIdentityService(
    createDrizzleProfilePersistence(testDatabase.execute),
  ));
}

async function counts() {
  const { rows } = await testDatabase.database.query(`
    select
      (select count(*)::int from workshop_publisher_profiles) as profiles,
      (select count(*)::int from workshop_profile_usage) as usage,
      (select count(*)::int from workshop_packages) as packages,
      (select count(*)::int from workshop_authoring_drafts) as drafts
  `);
  return rows[0];
}

describe('authenticated Workshop authoring HTTP transactions', () => {
  it.each(['daoyuan-session-development', 'daoyuan-embed-session-development'])(
    'commits profile, usage, package and first Draft through %s',
    async (cookieName) => {
      const handler = createWorkshopPackageCreateHttpHandlers({
        requestIdentity: requestIdentity(), environment,
      });

      const response = await handler.createMod(request('mods', {
        clientRequestId, displayName: 'Snow', slug: 'snow', attemptedType: 'dlc',
      }, cookieName));
      const created = workshopCreatedPackageDraftHttpResponseSchemaV1.parse(
        await response.json(),
      ).data;

      expect(response.status).toBe(201);
      expect(created).toMatchObject({ packageId: expect.stringMatching(/^mod:.*\.snow$/u), revision: 0 });
      await expect(counts()).resolves.toEqual({ profiles: 1, usage: 1, packages: 1, drafts: 1 });
    },
  );

  it('rejects an oversized title before creating a Workshop identity', async () => {
    const handler = createWorkshopPackageCreateHttpHandlers({
      requestIdentity: requestIdentity(), environment,
    });

    const response = await handler.createMod(request('mods', {
      clientRequestId,
      displayName: 'x'.repeat(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH + 1),
      slug: 'snow',
    }));

    expect(response.status).toBe(400);
    await expect(counts()).resolves.toEqual({ profiles: 0, usage: 0, packages: 0, drafts: 0 });
  });

  it('commits quick character creation through its HTTP handler', async () => {
    const handler = createWorkshopQuickCharacterHttpHandler({
      requestIdentity: requestIdentity(), environment,
    });
    const response = await handler(request('characters', { clientRequestId, characterName: '白雪' }));
    const created = workshopCreatedPackageDraftHttpResponseSchemaV1.parse(await response.json()).data;

    expect(response.status).toBe(201);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(created.packageId).toMatch(/\.character_/u);
    await expect(counts()).resolves.toEqual({ profiles: 1, usage: 1, packages: 1, drafts: 1 });
    const { rows } = await testDatabase.database.query('select authoring_mode from workshop_packages');
    expect(rows).toEqual([{ authoring_mode: 'single_character' }]);
  });

  it('rolls back the new identity when the authoring capability is denied', async () => {
    const handler = createWorkshopPackageCreateHttpHandlers({
      requestIdentity: requestIdentity(), environment,
    });

    const response = await handler.createDlc(request('dlc', {
      clientRequestId, displayName: 'Snow', slug: 'snow',
    }));

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ data: { code: 'FORBIDDEN' } });
    await expect(counts()).resolves.toEqual({ profiles: 0, usage: 0, packages: 0, drafts: 0 });
  });

  it('persists server-generated entry identity with the Draft CAS and rejects a stale retry', async () => {
    const identity = requestIdentity();
    const handler = createWorkshopPackageCreateHttpHandlers({ requestIdentity: identity, environment });
    const executor = createWorkshopSectionMutationExecutor({ requestIdentity: identity, environment });
    const { createEntry } = createWorkshopDraftSectionCommands({
      scriptAuthoringEnabled: async () => false,
      deploymentEnvironment: () => 'preview',
    });
    const packageResponse = await handler.createMod(request('mods', {
      clientRequestId, displayName: 'Snow', slug: 'snow',
    }));
    const { draftId } = workshopCreatedPackageDraftHttpResponseSchemaV1.parse(
      await packageResponse.json(),
    ).data;
    const createEntryRequest = () => request(`drafts/${draftId}/entries`, {
      expectedRevision: 0, type: 'worldbook', label: 'Lore',
    });

    const response = await executor.run(createEntryRequest(), Promise.resolve({ draftId }), 'POST', createEntry, 201);
    const created = createEnvelopeSchema(1, createdDraftEntrySchemaV1).parse(await response.json()).data;
    const stale = await executor.run(createEntryRequest(), Promise.resolve({ draftId }), 'POST', createEntry, 201);

    expect(response.status).toBe(201);
    expect(created.revision).toBe(1);
    expect(stale.status).toBe(409);
    await expect(stale.json()).resolves.toMatchObject({ data: { code: 'DRAFT_REVISION_CONFLICT' } });
    const { rows } = await testDatabase.database.query<{
      revision: bigint;
      worldbook_order: unknown;
      identities: number;
      entry_slices: number;
    }>(`
      select draft.revision,
        ordering.value_envelope #> '{data,value,worldbookOrder}' as worldbook_order,
        (select count(*)::int from workshop_package_entry_identities) as identities,
        (select count(*)::int from workshop_authoring_draft_slices
          where draft_id = draft.draft_id and kind = 'entry') as entry_slices
      from workshop_authoring_drafts draft
      join workshop_authoring_draft_slices ordering
        on ordering.draft_id = draft.draft_id and ordering.kind = 'ordering' and ordering.item_key = ''
      where draft.draft_id = $1
    `, [draftId], { rowMode: 'object' });
    expect({ ...rows[0], revision: Number(rows[0]?.revision) }).toEqual({
      revision: 1, worldbook_order: [created.entryId], identities: 1, entry_slices: 1,
    });
  });
});
