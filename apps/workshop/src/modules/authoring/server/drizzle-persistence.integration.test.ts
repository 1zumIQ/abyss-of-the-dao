import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { WorkshopAuthoringError } from '@/modules/authoring/domain';
import * as schema from '@/platform/database/schema';
import type {
  WorkshopDatabase,
  WorkshopDatabaseExecutor,
} from '@/platform/database/server';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { drizzle } from 'drizzle-orm/pglite';

import { createDrizzleAuthoringPersistence } from './drizzle-persistence';
import { createWorkshopAuthoringService } from './service';

const workshopRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../');
const migrationDirectory = resolve(workshopRoot, 'drizzle');
const migrationName = readdirSync(migrationDirectory).find((name) => name.endsWith('.sql'))!;
const migrationSql = readFileSync(resolve(migrationDirectory, migrationName), 'utf8');

const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789abd';
const workItemId = '01890d57-02d8-7cc1-98a1-123456789abe';
const draftId = '01890d57-02d8-7cc1-98a1-123456789abf';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const draft = {
  version: '',
  displayName: 'Snow',
  summary: '',
  dependencies: {},
  conflicts: {},
  entries: {},
  ordering: { worldbookOrder: [], regexOrder: [], styleOrder: [] },
  readme: null,
  styles: {},
  assets: {},
};

let database: PGlite;
let service: ReturnType<typeof createWorkshopAuthoringService>;

beforeAll(async () => {
  database = new PGlite();
  await database.exec(migrationSql);
  await database.exec(`
    insert into workshop_publisher_profiles (
      profile_id, discord_subject_key, publisher_id,
      last_known_username, last_known_display_name
    ) values (
      '${profileId}', 'dsk_v1_${'b'.repeat(64)}', '${publisherId}', 'snow', 'Snow'
    );
    insert into workshop_profile_usage (profile_id) values ('${profileId}');
  `);
  const pgliteDatabase = drizzle(database, { schema });
  const execute: WorkshopDatabaseExecutor = async (operation) => operation(
    pgliteDatabase as unknown as WorkshopDatabase,
  );
  const generatedIds = [packageRecordId, workItemId, draftId][Symbol.iterator]();
  service = createWorkshopAuthoringService(
    createDrizzleAuthoringPersistence(execute),
    () => generatedIds.next().value!,
  );
});

afterAll(async () => {
  await database.close();
});

describe('Drizzle Workshop authoring persistence', () => {
  it('creates package, workflow, draft and quota usage atomically', async () => {
    await expect(service.createPackageDraft({
      type: 'mod',
      slug: 'snow',
      ownerProfileId: profileId,
      publisherId,
      createdByProfileId: profileId,
      draft,
    })).resolves.toEqual({
      packageRecordId,
      packageId: `mod:${publisherId}.snow`,
      workItemId,
      draftId,
      revision: 0,
    });
    const usage = await database.query<{ mutable_draft_bytes: bigint }>(
      'select mutable_draft_bytes from workshop_profile_usage where profile_id = $1',
      [profileId],
      { rowMode: 'object' },
    );
    expect(Number(usage.rows[0]?.mutable_draft_bytes)).toBeGreaterThan(0);
  });

  it('updates content and quota with one revision CAS', async () => {
    const saved = await service.saveDraft({
      draftId,
      expectedRevision: 0,
      updatedByProfileId: profileId,
      draft: { ...draft, summary: 'Updated' },
    });
    expect(saved).toMatchObject({ draftId, revision: 1, changed: true });

    await expect(service.saveDraft({
      draftId,
      expectedRevision: 0,
      updatedByProfileId: profileId,
      draft: { ...draft, summary: 'Stale' },
    })).rejects.toMatchObject({
      code: 'DRAFT_REVISION_CONFLICT',
    } satisfies Partial<WorkshopAuthoringError>);
  });

  it('rolls back an over-quota save without advancing revision', async () => {
    await expect(service.saveDraft({
      draftId,
      expectedRevision: 1,
      updatedByProfileId: profileId,
      draft: { ...draft, readme: 'x'.repeat(8 * 1024 * 1024) },
    })).rejects.toMatchObject({
      code: 'MUTABLE_DRAFT_QUOTA_EXCEEDED',
    } satisfies Partial<WorkshopAuthoringError>);

    const result = await database.query<{ revision: bigint; summary: string }>(`
      select revision, content_envelope -> 'data' ->> 'summary' as summary
      from workshop_authoring_drafts where draft_id = $1
    `, [draftId], { rowMode: 'object' });
    expect(Number(result.rows[0]?.revision)).toBe(1);
    expect(result.rows[0]?.summary).toBe('Updated');
  });
});
