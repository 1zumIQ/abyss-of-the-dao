import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES } from '@/modules/authoring/domain';

const sourceMigrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../drizzle',
);
const temporaryDirectories: string[] = [];
const journalSchema = z.object({
  version: z.string(),
  dialect: z.literal('postgresql'),
  entries: z.array(z.object({
    idx: z.number().int().nonnegative(),
    version: z.string(),
    when: z.number().int().positive(),
    tag: z.string(),
    breakpoints: z.boolean(),
  })),
});

const ownerProfileId = '019b1022-8a8e-7a86-96e8-3d458ac39001';
const secondProfileId = '019b1022-8a8e-7a86-96e8-3d458ac39002';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const secondPublisherId = `pub_v1_${'b'.repeat(32)}`;
const rulesetVersion = 'quota-migration-v1';
const rulesetManifestHash = 'f'.repeat(64);

function fixtureId(value: number): string {
  return `019b1022-8a8e-7a86-96e8-${value.toString(16).padStart(12, '0')}`;
}

type LifecycleFixture = Readonly<{
  key: string;
  packageRecordId: string;
  workItemId: string;
  draftId: string;
  slug: string;
  status:
    | 'draft'
    | 'awaiting_review'
    | 'rejected'
    | 'approved'
    | 'publish_failed'
    | 'published';
  contentBytes: number;
  packageType?: 'mod' | 'dlc';
  completed?: boolean;
  softDeleted?: boolean;
  revisedFromSubmissionId?: string;
}>;

const fixtures = {
  draft: {
    key: 'draft',
    packageRecordId: fixtureId(0x100),
    workItemId: fixtureId(0x101),
    draftId: fixtureId(0x102),
    slug: 'draft_item',
    status: 'draft',
    contentBytes: 100,
  },
  awaiting: {
    key: 'awaiting',
    packageRecordId: fixtureId(0x110),
    workItemId: fixtureId(0x111),
    draftId: fixtureId(0x112),
    slug: 'awaiting_item',
    status: 'awaiting_review',
    contentBytes: 5_000_000,
  },
  rejected: {
    key: 'rejected',
    packageRecordId: fixtureId(0x120),
    workItemId: fixtureId(0x121),
    draftId: fixtureId(0x122),
    slug: 'rejected_item',
    status: 'rejected',
    completed: true,
    contentBytes: 200,
  },
  approved: {
    key: 'approved',
    packageRecordId: fixtureId(0x130),
    workItemId: fixtureId(0x131),
    draftId: fixtureId(0x132),
    slug: 'approved_item',
    status: 'approved',
    contentBytes: 5_000_000,
  },
  publishFailed: {
    key: 'publish_failed',
    packageRecordId: fixtureId(0x140),
    workItemId: fixtureId(0x141),
    draftId: fixtureId(0x142),
    slug: 'failed_item',
    status: 'publish_failed',
    contentBytes: 300,
    softDeleted: true,
  },
  revisedSource: {
    key: 'revised_source',
    packageRecordId: fixtureId(0x150),
    workItemId: fixtureId(0x151),
    draftId: fixtureId(0x152),
    slug: 'revised_item',
    status: 'rejected',
    completed: true,
    contentBytes: 250,
  },
  revisedSuccessor: {
    key: 'revised_successor',
    packageRecordId: fixtureId(0x150),
    workItemId: fixtureId(0x153),
    draftId: fixtureId(0x154),
    slug: 'revised_item',
    status: 'draft',
    contentBytes: 400,
    revisedFromSubmissionId: fixtureId(0x155),
  },
  published: {
    key: 'published',
    packageRecordId: fixtureId(0x160),
    workItemId: fixtureId(0x161),
    draftId: fixtureId(0x162),
    slug: 'published_item',
    status: 'published',
    completed: true,
    contentBytes: 600,
  },
  dlc: {
    key: 'dlc',
    packageRecordId: fixtureId(0x170),
    workItemId: fixtureId(0x171),
    draftId: fixtureId(0x172),
    slug: 'shared_dlc',
    status: 'draft',
    contentBytes: 700,
    packageType: 'dlc',
  },
} satisfies Record<string, LifecycleFixture>;

const sourceFixtures = [
  fixtures.awaiting,
  fixtures.rejected,
  fixtures.approved,
  fixtures.publishFailed,
  fixtures.revisedSource,
  fixtures.published,
] as const;

async function createInitialRebaselineFolder(): Promise<string> {
  const temporaryDirectory = await mkdtemp(
    join(tmpdir(), 'daoyuan-workshop-quota-migration-'),
  );
  temporaryDirectories.push(temporaryDirectory);
  const journal = journalSchema.parse(JSON.parse(await readFile(
    resolve(sourceMigrationsFolder, 'meta/_journal.json'),
    'utf8',
  )) as unknown);
  const entries = journal.entries.slice(0, 2);
  if (
    entries[0]?.tag.endsWith('_workshop_database_baseline') !== true
    || entries[1]?.tag.endsWith('_workshop_database_integrity') !== true
  ) {
    throw new Error('Workshop initial rebaseline pair is missing or reordered');
  }
  await mkdir(resolve(temporaryDirectory, 'meta'));
  await Promise.all(entries.map(({ tag }) => copyFile(
    resolve(sourceMigrationsFolder, `${tag}.sql`),
    resolve(temporaryDirectory, `${tag}.sql`),
  )));
  await writeFile(
    resolve(temporaryDirectory, 'meta/_journal.json'),
    `${JSON.stringify({ ...journal, entries }, null, 2)}\n`,
  );
  return temporaryDirectory;
}

function packageId(fixture: LifecycleFixture): string {
  return fixture.packageType === 'dlc'
    ? `dlc:daoyuan.${fixture.slug}`
    : `mod:${publisherId}.${fixture.slug}`;
}

async function seedPackage(
  database: PGlite,
  fixture: LifecycleFixture,
): Promise<void> {
  const packageType = fixture.packageType ?? 'mod';
  if (fixture === fixtures.revisedSuccessor) return;
  await database.query(`
    insert into workshop_packages (
      package_record_id, type, slug, owner_profile_id, publisher_id,
      created_by_profile_id, first_published_at, deleted_at,
      deleted_by_profile_id, availability_revision, availability_updated_at,
      created_at, updated_at
    ) values (
      $1, $2::workshop_package_type, $3,
      case when $2 = 'mod' then $4::uuid else null end,
      case when $2 = 'mod' then $5 else null end,
      $4,
      case when $6::boolean then '2026-07-02T00:00:00Z'::timestamptz else null end,
      case when $6::boolean then '2026-07-03T00:00:00Z'::timestamptz else null end,
      case when $6::boolean then $4::uuid else null end,
      case when $6::boolean then 1 else 0 end,
      case when $6::boolean
        then '2026-07-03T00:00:00Z'::timestamptz
        else '2026-07-01T00:00:00Z'::timestamptz end,
      '2026-07-01T00:00:00Z',
      case when $6::boolean
        then '2026-07-03T00:00:00Z'::timestamptz
        else '2026-07-01T00:00:00Z'::timestamptz end
    )
  `, [
    fixture.packageRecordId,
    packageType,
    fixture.slug,
    ownerProfileId,
    publisherId,
    fixture.softDeleted ?? false,
  ]);
}

async function seedWorkflowAndDraft(
  database: PGlite,
  fixture: LifecycleFixture,
): Promise<void> {
  await database.query(`
    insert into workshop_package_version_workflows (
      work_item_id, package_record_id, revised_from_submission_id, status,
      created_by_profile_id, created_at, updated_at, completed_at
    ) values (
      $1, $2, $3, $4::workshop_work_item_status, $5,
      '2026-07-01T00:00:00Z', '2026-07-02T00:00:00Z',
      case when $6::boolean then '2026-07-02T00:00:00Z'::timestamptz else null end
    )
  `, [
    fixture.workItemId,
    fixture.packageRecordId,
    fixture.revisedFromSubmissionId ?? null,
    fixture.status,
    ownerProfileId,
    fixture.completed ?? false,
  ]);
  await database.query(`
    insert into workshop_authoring_drafts (
      draft_id, work_item_id, content_envelope, content_hash, payload_bytes,
      base_content_hash, base_payload_bytes, created_by_profile_id,
      updated_by_profile_id, frozen_at, created_at, updated_at
    ) values (
      $1, $2, '{"schemaVersion":1,"data":{}}'::jsonb, $3, $4,
      $3, $4, $5, $5,
      case when $6 <> 'draft' then '2026-07-02T00:00:00Z'::timestamptz else null end,
      '2026-07-01T00:00:00Z', '2026-07-02T00:00:00Z'
    )
  `, [
    fixture.draftId,
    fixture.workItemId,
    fixture.key.charCodeAt(0).toString(16).padStart(64, '0'),
    fixture.status === 'draft' ? fixture.contentBytes : 29,
    ownerProfileId,
    fixture.status,
  ]);
}

async function seedSubmission(
  database: PGlite,
  fixture: LifecycleFixture,
  ordinal: number,
): Promise<string> {
  const snapshotId = fixtureId(0x300 + ordinal * 4);
  const validationRunId = fixtureId(0x301 + ordinal * 4);
  const submissionId = fixture === fixtures.revisedSource
    ? fixtures.revisedSuccessor.revisedFromSubmissionId!
    : fixtureId(0x302 + ordinal * 4);
  const contentHash = ordinal.toString(16).padStart(64, '0');
  const snapshotHash = (ordinal + 20).toString(16).padStart(64, '0');
  const reportHash = (ordinal + 40).toString(16).padStart(64, '0');
  const snapshotEnvelope = {
    schemaVersion: 1,
    data: {
      catalogHash: snapshotHash,
      trustedCatalog: { schemaVersion: 1, data: {} },
      assetSources: {},
    },
  };
  await database.query(`
    insert into workshop_validation_snapshots (
      snapshot_id, package_record_id, work_item_id, draft_id, revision,
      source_draft_hash, snapshot_hash, content_envelope, payload_bytes,
      created_by_profile_id, created_at
    ) values (
      $1, $2, $3, $4, 0, $5, $6, $7::jsonb, 29, $8,
      '2026-07-01T01:00:00Z'
    )
  `, [
    snapshotId,
    fixture.packageRecordId,
    fixture.workItemId,
    fixture.draftId,
    fixture.key.charCodeAt(0).toString(16).padStart(64, '0'),
    snapshotHash,
    JSON.stringify(snapshotEnvelope),
    ownerProfileId,
  ]);
  await database.query(`
    insert into workshop_validation_runs (
      validation_run_id, snapshot_id, ruleset_version, status,
      next_dispatch_at, dispatch_updated_at, claim_token, claim_generation,
      attempt_count, claim_acquired_at, report_envelope, report_hash,
      error_count, warning_count, info_count, submission_candidate_envelope,
      submission_content_hash, submission_payload_bytes,
      created_by_profile_id, created_at, deadline_at, started_at,
      completed_at, updated_at
    ) values (
      $1, $2, $3, 'completed', null, '2026-07-01T01:00:00Z', $4, 1,
      1, '2026-07-01T01:00:00Z',
      '{"schemaVersion":1,"data":{}}'::jsonb, $5,
      0, 0, 0, '{"schemaVersion":1,"data":{}}'::jsonb, $6, $7,
      $8, '2026-07-01T01:00:00Z', '2026-07-01T01:03:00Z',
      '2026-07-01T01:00:00Z', '2026-07-01T01:01:00Z',
      '2026-07-01T01:01:00Z'
    )
  `, [
    validationRunId,
    snapshotId,
    rulesetVersion,
    fixtureId(0x500 + ordinal),
    reportHash,
    contentHash,
    fixture.contentBytes,
    ownerProfileId,
  ]);
  await database.query(`
    insert into workshop_submissions (
      submission_id, package_record_id, package_id, work_item_id,
      validation_run_id, content_hash, review_queue_summary_envelope,
      version, submitted_by_profile_id, submitted_at
    ) values (
      $1, $2, $3, $4, $5, $6, $7::jsonb, '1.0.0', $8,
      '2026-07-01T01:02:00Z'
    )
  `, [
    submissionId,
    fixture.packageRecordId,
    packageId(fixture),
    fixture.workItemId,
    validationRunId,
    contentHash,
    JSON.stringify({
      schemaVersion: 1,
      data: {
        packageId: packageId(fixture),
        packageType: fixture.packageType ?? 'mod',
        version: '1.0.0',
        displayName: fixture.slug,
      },
    }),
    ownerProfileId,
  ]);
  return submissionId;
}

async function seedPrivateImage(input: Readonly<{
  database: PGlite;
  packageRecordId: string;
  draftId: string;
  submissionId?: string;
  ownerProfileId: string;
  ordinal: number;
  byteLength: number;
}>): Promise<Readonly<{ privateObjectId: string; assetId: string }>> {
  const privateObjectId = fixtureId(0x600 + input.ordinal * 3);
  const assetId = fixtureId(0x601 + input.ordinal * 3);
  const sha256 = (input.ordinal + 80).toString(16).padStart(64, '0');
  const submissionOnly = input.submissionId !== undefined;
  await input.database.query(`
    insert into workshop_package_asset_identities (asset_id, package_record_id)
    values ($1, $2)
  `, [assetId, input.packageRecordId]);
  await input.database.query(`
    insert into workshop_private_image_objects (
      private_object_id, source_upload_intent_id, owner_profile_id,
      package_record_id, environment, state, pathname, blob_url, blob_id,
      sha256, mime_type, normalizer_version, width, height, byte_length,
      blur_data_url, etag, reference_count, mutable_reference_count,
      quota_released_at, created_at, updated_at
    ) values (
      $1, $2, $3, $4, 'preview', 'active', $5,
      'https://private.example/' || $1::uuid::text, $6, $7, 'image/webp',
      'sharp-static-webp-v1', 64, 64, $8,
      'data:image/webp;base64,AAAA', 'quota-migration-etag',
      1, case when $9::boolean then 0 else 1 end,
      case when $9::boolean then '2026-07-02T00:00:00Z'::timestamptz else null end,
      '2026-07-01T00:00:00Z', '2026-07-02T00:00:00Z'
    )
  `, [
    privateObjectId,
    fixtureId(0x700 + input.ordinal),
    input.ownerProfileId,
    input.packageRecordId,
    `packages/${input.packageRecordId}/drafts/${input.draftId}/assets/${privateObjectId}/${sha256}.webp`,
    `sha256:${sha256}`,
    sha256,
    input.byteLength,
    submissionOnly,
  ]);
  if (input.submissionId) {
    await input.database.query(`
      insert into workshop_submission_private_image_references (
        submission_id, asset_id, private_object_id, blob_id
      ) values ($1, $2, $3, $4)
    `, [input.submissionId, assetId, privateObjectId, `sha256:${sha256}`]);
  } else {
    await input.database.query(`
      insert into workshop_draft_private_image_references (
        draft_id, asset_id, private_object_id, package_record_id
      ) values ($1, $2, $3, $4)
    `, [input.draftId, assetId, privateObjectId, input.packageRecordId]);
  }
  return { privateObjectId, assetId };
}

async function seedLegacyLifecycle(database: PGlite) {
  await database.exec('set session_replication_role = replica');
  try {
    await database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name, public_display_name
      ) values
        ($1, $2, $3, 'owner', 'Owner', 'Owner'),
        ($4, $5, $6, 'second', 'Second', 'Second')
    `, [
      ownerProfileId,
      `dsk_v1_${'a'.repeat(64)}`,
      publisherId,
      secondProfileId,
      `dsk_v1_${'b'.repeat(64)}`,
      secondPublisherId,
    ]);
    await database.query(`
      insert into workshop_profile_usage (
        profile_id, mutable_draft_bytes, private_blob_bytes,
        private_blob_reserved_bytes
      ) values ($1, 500, 2048, 0), ($2, 0, 1024, 0)
    `, [ownerProfileId, secondProfileId]);
    await database.query(`
      insert into workshop_validation_rulesets (
        ruleset_version, manifest_hash, descriptor_envelope, sealed_at,
        registered_at
      ) values (
        $1, $2, $3::jsonb, '2026-07-01T00:00:01Z',
        '2026-07-01T00:00:00Z'
      )
    `, [
      rulesetVersion,
      rulesetManifestHash,
      JSON.stringify({
        schemaVersion: 1,
        data: { rulesetVersion, manifestHash: rulesetManifestHash, rules: [] },
      }),
    ]);

    const packageFixtures = [
      fixtures.draft,
      fixtures.awaiting,
      fixtures.rejected,
      fixtures.approved,
      fixtures.publishFailed,
      fixtures.revisedSource,
      fixtures.published,
      fixtures.dlc,
    ];
    for (const fixture of packageFixtures) await seedPackage(database, fixture);
    for (const fixture of [...packageFixtures, fixtures.revisedSuccessor]) {
      await seedWorkflowAndDraft(database, fixture);
    }

    const submissions = new Map<string, string>();
    for (const [index, fixture] of sourceFixtures.entries()) {
      submissions.set(fixture.key, await seedSubmission(database, fixture, index + 1));
    }

    const awaitingImage = await seedPrivateImage({
      database,
      packageRecordId: fixtures.awaiting.packageRecordId,
      draftId: fixtures.awaiting.draftId,
      submissionId: submissions.get(fixtures.awaiting.key),
      ownerProfileId,
      ordinal: 1,
      byteLength: 4096,
    });
    const dlcOwnerImage = await seedPrivateImage({
      database,
      packageRecordId: fixtures.dlc.packageRecordId,
      draftId: fixtures.dlc.draftId,
      ownerProfileId,
      ordinal: 2,
      byteLength: 2048,
    });
    const dlcSecondImage = await seedPrivateImage({
      database,
      packageRecordId: fixtures.dlc.packageRecordId,
      draftId: fixtures.dlc.draftId,
      ownerProfileId: secondProfileId,
      ordinal: 3,
      byteLength: 1024,
    });
    return { awaitingImage, dlcOwnerImage, dlcSecondImage };
  } finally {
    await database.exec('set session_replication_role = origin');
  }
}

afterEach(async () => {
  for (const directory of temporaryDirectories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

describe('Workshop unpublished quota migration', () => {
  it('backfills every current lifecycle holder and grandfathers exact overage', async () => {
    const initialFolder = await createInitialRebaselineFolder();
    const database = new PGlite();
    const drizzleDatabase = drizzle(database);
    const migrationOptions = {
      migrationsSchema: 'drizzle',
      migrationsTable: '__workshop_migrations',
    } as const;
    try {
      await migrate(drizzleDatabase, {
        ...migrationOptions,
        migrationsFolder: initialFolder,
      });
      const images = await seedLegacyLifecycle(database);
      await migrate(drizzleDatabase, {
        ...migrationOptions,
        migrationsFolder: sourceMigrationsFolder,
      });

      const allocations = await database.query<{
        slug: string;
        work_item_id: string;
        content_owner_profile_id: string | null;
        content_bytes: number;
      }>(`
        select package.slug, allocation.work_item_id,
          allocation.content_owner_profile_id, allocation.content_bytes::int
        from workshop_unpublished_quota_allocations allocation
        join workshop_packages package
          on package.package_record_id = allocation.package_record_id
        order by package.slug
      `);
      expect(allocations.rows).toEqual([
        {
          slug: fixtures.approved.slug,
          work_item_id: fixtures.approved.workItemId,
          content_owner_profile_id: ownerProfileId,
          content_bytes: fixtures.approved.contentBytes,
        },
        {
          slug: fixtures.awaiting.slug,
          work_item_id: fixtures.awaiting.workItemId,
          content_owner_profile_id: ownerProfileId,
          content_bytes: fixtures.awaiting.contentBytes,
        },
        {
          slug: fixtures.draft.slug,
          work_item_id: fixtures.draft.workItemId,
          content_owner_profile_id: ownerProfileId,
          content_bytes: fixtures.draft.contentBytes,
        },
        {
          slug: fixtures.publishFailed.slug,
          work_item_id: fixtures.publishFailed.workItemId,
          content_owner_profile_id: ownerProfileId,
          content_bytes: fixtures.publishFailed.contentBytes,
        },
        {
          slug: fixtures.rejected.slug,
          work_item_id: fixtures.rejected.workItemId,
          content_owner_profile_id: ownerProfileId,
          content_bytes: fixtures.rejected.contentBytes,
        },
        {
          slug: fixtures.revisedSuccessor.slug,
          work_item_id: fixtures.revisedSuccessor.workItemId,
          content_owner_profile_id: ownerProfileId,
          content_bytes: fixtures.revisedSuccessor.contentBytes,
        },
        {
          slug: fixtures.dlc.slug,
          work_item_id: fixtures.dlc.workItemId,
          content_owner_profile_id: null,
          content_bytes: 0,
        },
      ].sort((left, right) => left.slug.localeCompare(right.slug)));

      const imageAllocations = await database.query<{
        package_record_id: string;
        private_object_id: string;
      }>(`
        select package_record_id, private_object_id
        from workshop_unpublished_private_image_allocations
        order by package_record_id, private_object_id
      `);
      expect(imageAllocations.rows).toEqual([
        {
          package_record_id: fixtures.awaiting.packageRecordId,
          private_object_id: images.awaitingImage.privateObjectId,
        },
        {
          package_record_id: fixtures.dlc.packageRecordId,
          private_object_id: images.dlcOwnerImage.privateObjectId,
        },
        {
          package_record_id: fixtures.dlc.packageRecordId,
          private_object_id: images.dlcSecondImage.privateObjectId,
        },
      ].sort((left, right) => (
        left.package_record_id.localeCompare(right.package_record_id)
          || left.private_object_id.localeCompare(right.private_object_id)
      )));

      const ownerContentBytes = fixtures.draft.contentBytes
        + fixtures.awaiting.contentBytes
        + fixtures.rejected.contentBytes
        + fixtures.approved.contentBytes
        + fixtures.publishFailed.contentBytes
        + fixtures.revisedSuccessor.contentBytes;
      const usage = await database.query<{
        profile_id: string;
        unpublished_content_bytes: number;
        unpublished_private_blob_bytes: number;
      }>(`
        select profile_id, unpublished_content_bytes::int,
          unpublished_private_blob_bytes::int
        from workshop_profile_usage
        order by profile_id
      `);
      expect(ownerContentBytes).toBeGreaterThan(WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES);
      expect(usage.rows).toEqual([
        {
          profile_id: ownerProfileId,
          unpublished_content_bytes: ownerContentBytes,
          unpublished_private_blob_bytes: 6144,
        },
        {
          profile_id: secondProfileId,
          unpublished_content_bytes: 0,
          unpublished_private_blob_bytes: 1024,
        },
      ]);

      const retainedSubmissionImage = await database.query<{
        quota_retained: boolean;
        reference_count: number;
        mutable_reference_count: number;
      }>(`
        select quota_released_at is null quota_retained,
          reference_count::int, mutable_reference_count::int
        from workshop_private_image_objects
        where private_object_id = $1
      `, [images.awaitingImage.privateObjectId]);
      expect(retainedSubmissionImage.rows).toEqual([{
        quota_retained: true,
        reference_count: 1,
        mutable_reference_count: 0,
      }]);

      await expect(database.query(`
        update workshop_unpublished_quota_allocations
        set content_bytes = content_bytes + 1
        where package_record_id = $1
      `, [fixtures.draft.packageRecordId])).rejects.toThrow(
        'Workshop unpublished content quota is exhausted',
      );

      await database.query(
        'delete from workshop_packages where package_record_id = $1',
        [fixtures.draft.packageRecordId],
      );
      const released = await database.query<{
        unpublished_content_bytes: number;
        allocation_exists: boolean;
      }>(`
        select usage.unpublished_content_bytes::int,
          exists (
            select 1 from workshop_unpublished_quota_allocations allocation
            where allocation.package_record_id = $2
          ) allocation_exists
        from workshop_profile_usage usage
        where usage.profile_id = $1
      `, [ownerProfileId, fixtures.draft.packageRecordId]);
      expect(released.rows).toEqual([{
        unpublished_content_bytes: ownerContentBytes - fixtures.draft.contentBytes,
        allocation_exists: false,
      }]);
    } finally {
      await database.close();
    }
  });
});
