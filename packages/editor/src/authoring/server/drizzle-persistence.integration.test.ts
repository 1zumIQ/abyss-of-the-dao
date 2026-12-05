import { seedTestEntryContentObjects } from '@daoyuan/assets/testing/entry-content-objects';
import { createTestEntryContentStore } from '@daoyuan/domain/submission/testing/validation-fixtures';
import { attachCreatedResourceEntry } from '@daoyuan/editor/domain/entry-resource-mutations';
import { createDraftEntry } from '@daoyuan/editor/domain/entry-mutations';
import { isWorkshopEntityEntry } from '@daoyuan/domain/entry-content/facts';
import {
  DYMOD_ARTIFACT_MEDIA_TYPE,
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
} from '@daoyuan/domain/dymod/media-types';

import { createHash } from 'node:crypto';
import { readFailurePhase } from '@daoyuan/monitoring/failure-phase';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  WorkshopAuthoringError,
} from '@daoyuan/editor/domain/contracts';
import {
  WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES,
  WORKSHOP_AUTHORING_README_SOURCE_MAX_BYTES,
  WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES,
  workshopAuthoringCanonicalDocumentByteLength,
  workshopAuthoringTextByteLength,
} from '@daoyuan/editor/domain/section-size';
import {
  createBlankAuthoringDraft,
} from '@daoyuan/editor/domain/blank-draft';
import {
  parseTavernJsonImport,
  type TavernJsonImportExistingEntry,
} from '@daoyuan/editor/domain/tavern-json-import';
import {
  type CreatedPackageDraft,
} from '@daoyuan/editor/authoring/domain';
import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
} from '@daoyuan/domain/normalized-image';
import {
  WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';
import {
  PUBLICATION_BUILD_PROFILE_V1,
  PUBLICATION_BUILD_PROFILE_V4,
  publicationBuildPlanCodec,
} from '@daoyuan/publication/domain/build-plan';
import {
  publicationBuildCodec,
} from '@daoyuan/publication/domain';
import { createWorkshopPublicationCleanupService } from '@daoyuan/publication/server/cleanup-service';
import { workshopPublicDownloadUrl } from '@daoyuan/domain/assets/object-url';
import {
  registrySnapshotPublicationSourceCodec,
} from '@daoyuan/registry/domain/snapshot-publication';
import {
  createDrizzleWorkshopPublicationCleanupPersistence,
} from '@daoyuan/publication/server/drizzle-cleanup-persistence';
import * as workshopSchema from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabase } from '@daoyuan/database/workshop/contract';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drizzle } from 'drizzle-orm/pglite';
import {
  withReplicaFixtureWrites,
  createWorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { workshopDlcPackageId, workshopModPackageId } from '@daoyuan/content/workshop-identity';

import {
  deleteWorkshopDraftAsset,
  deleteWorkshopDraftCover,
  mutateWorkshopDraftAsset,
  renameWorkshopDraftAsset,
} from './asset-mutations';
import { canReadCurrentDraft, readCurrentDraftSource } from './current-draft-source';
import { readAuthoringEntry, readAuthoringEntryList } from './section-read-query';
import { persistDraftAssetMutation } from './drizzle-persistence';
import { applyDraftUpdate, persistWorkshopDraftMutation } from './drizzle-draft-write';
import { encodeAuthoringDraftForStorage } from '@daoyuan/editor/drafts/draft-storage';
import { dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';
import { persistWorkshopPackageDraft } from './drizzle-package-create';
import { workshopCreationCommandHash } from './creation-command';
import type {
  MutateAuthoringDraftRecord,
  MutateDraftAssetRecord,
} from './persistence';
import { createWorkshopPackageDraft } from './package-create';
import { updateWorkshopDraftRelations } from './relation-mutation';
import { deleteWorkshopUnpublishedPackage } from './package-mutations';
import {
  convertWorkshopDraftEntry,
  createWorkshopDraftEntry,
  updateWorkshopDraftEntryMetadata,
  createWorkshopDraftStyle,
  deleteWorkshopDraftEntries,
  deleteWorkshopDraftEntry,
  deleteWorkshopDraftStyle,
  importWorkshopDraftEntries,
  reorderWorkshopDraftEntries,
  reorderWorkshopDraftStyles,
  updateWorkshopDraftOpeningPresets,
  updateWorkshopDraftBasic,
  updateWorkshopDraftEntry,
  updateWorkshopDraftReadme,
  updateWorkshopDraftStyle,
  type WorkshopSectionMutationOptions,
} from './section-mutations';

const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const otherProfileId = '01890d57-02d8-7cc1-98a1-123456789abb';
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789abd';
const workItemId = '01890d57-02d8-7cc1-98a1-123456789abe';
const draftId = '01890d57-02d8-7cc1-98a1-123456789abf';
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac3';
const otherEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac4';
const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789ac5';
const privateObjectId = '01890d57-02d8-7cc1-98a1-123456789ac6';
const privateUploadIntentId = '01890d57-02d8-7cc1-98a1-123456789ac7';
const privateClientRequestId = '01890d57-02d8-7cc1-98a1-123456789ac8';
const inheritedAssetId = 'asset_01890d57-02d8-7cc1-98a1-123456789acb';
const inheritedReleaseId = '01890d57-02d8-7cc1-98a1-123456789acc';
const releasePublicationId = '01890d57-02d8-7cc1-98a1-123456789ad5';
const publicationAttemptId = '01890d57-02d8-7cc1-98a1-123456789ad6';
const publicationObjectId = '01890d57-02d8-7cc1-98a1-123456789ad7';
const publicationBuildId = '01890d57-02d8-7cc1-98a1-123456789ae1';
const cleanupBatchId = '01890d57-02d8-7cc1-98a1-123456789ad8';
const cleanupItemId = '01890d57-02d8-7cc1-98a1-123456789ad9';
const cleanupRunId = '01890d57-02d8-7cc1-98a1-123456789ada';
const cleanupOutboxId = '01890d57-02d8-7cc1-98a1-123456789adb';
const plannedReleaseId = '01890d57-02d8-7cc1-98a1-123456789adf';
const cleanupAssetId = '01890d57-02d8-7cc1-98a1-123456789ae0';
const registryRequestId = '01890d57-02d8-7cc1-98a1-123456789ae2';
const registryObjectId = '01890d57-02d8-7cc1-98a1-123456789ae3';
const registrySnapshotId = '01890d57-02d8-7cc1-98a1-123456789ae4';
const registryIndexObjectId = '01890d57-02d8-7cc1-98a1-123456789ae5';
const assetGcOutboxId = '01890d57-02d8-7cc1-98a1-123456789ae6';
const packageGcOutboxId = '01890d57-02d8-7cc1-98a1-123456789ae7';
const validationSnapshotId = '01890d57-02d8-7cc1-98a1-123456789ae8';
const validationRunId = '01890d57-02d8-7cc1-98a1-123456789ae9';
const submissionId = '01890d57-02d8-7cc1-98a1-123456789aeb';
const assetBlobId = `sha256:${'f'.repeat(64)}`;
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const otherPublisherId = `pub_v1_${'c'.repeat(32)}`;
const actor: WorkshopActor = {
  profileId,
  publisherId,
  status: 'active',
  roles: [],
};
const otherActor: WorkshopActor = {
  profileId: otherProfileId,
  publisherId: otherPublisherId,
  status: 'active',
  roles: [],
};
const createCommand = {
  schemaVersion: 1 as const,
  data: {
    clientRequestId: privateClientRequestId,
    displayName: 'Snow',
    slug: 'snow',
  },
};

let testDatabase: WorkshopPGliteTestDatabase;
let database: WorkshopPGliteTestDatabase['database'];
let generateAuthoringId: () => string;
let sectionMutationOptions: WorkshopSectionMutationOptions;

type QueryLogEntry = Readonly<{ query: string; params: readonly unknown[] }>;

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  database = testDatabase.database;
  await database.exec(`
    insert into workshop_publisher_profiles (
      profile_id, discord_subject_key, publisher_id,
      last_known_username, last_known_display_name
    ) values
      (
        '${profileId}', 'dsk_v1_${'b'.repeat(64)}', '${publisherId}', 'snow', 'Snow'
      ),
      (
        '${otherProfileId}', 'dsk_v1_${'d'.repeat(64)}', '${otherPublisherId}',
        'rain', 'Rain'
      );
    insert into workshop_profile_usage (profile_id) values
      ('${profileId}'), ('${otherProfileId}');
  `);
  const generatedIds = [
    packageRecordId,
    workItemId,
    draftId,
    entryId.slice('entry_'.length),
    otherEntryId.slice('entry_'.length),
    assetGcOutboxId,
  ][Symbol.iterator]();
  generateAuthoringId = () => generatedIds.next().value!;
  sectionMutationOptions = Object.freeze({ generateEntryId: generateAuthoringId });
});

afterEach(async () => {
  await testDatabase.close();
});

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((db) => db.transaction(operation));
}

function requestIdentity(): WorkshopRequestIdentity<WorkshopDatabaseTransaction> {
  return {
    readActor: async () => actor,
    async withExistingActor(_request, callback) {
      return inTransaction(async (transaction) => ({
        actor,
        created: false,
        lookupKeyRotated: false,
        result: await callback(actor, transaction),
      }));
    },
    async withMutationActor(_request, mutation) {
      return inTransaction(async (transaction) => {
        const decision = await mutation(actor, transaction);
        if (decision.status === 'rollback') throw decision.error;
        return {
          actor,
          created: false,
          lookupKeyRotated: false,
          result: decision.value,
        };
      });
    },
  };
}

function inLoggedTransaction<Result>(
  entries: QueryLogEntry[],
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  const loggedDatabase = drizzle(database, {
    schema: workshopSchema,
    logger: {
      logQuery(query, params) {
        entries.push({ query, params: [...params] });
      },
    },
  });
  return (loggedDatabase as unknown as WorkshopDatabase).transaction(operation);
}

async function createInitialDraft(): Promise<CreatedPackageDraft> {
  return inTransaction((transaction) => createWorkshopPackageDraft(
    actor,
    transaction,
    'mod',
    createCommand,
    generateAuthoringId,
  ));
}

async function readDraft() {
  const source = await inTransaction((transaction) => (
    readCurrentDraftSource(transaction, draftId)
  ));
  if (!source) throw new Error('Expected the current authoring Draft source');
  return source;
}

function mutateDraft<Result>(record: MutateAuthoringDraftRecord<Result>) {
  return inTransaction((transaction) => persistWorkshopDraftMutation(transaction, record));
}

function mutateAsset(
  record: MutateDraftAssetRecord,
  queryLog?: QueryLogEntry[],
) {
  const operation = (transaction: WorkshopDatabaseTransaction) => (
    persistDraftAssetMutation(transaction, record)
  );
  return queryLog
    ? inLoggedTransaction(queryLog, operation)
    : inTransaction(operation);
}

const testEntryContent = createTestEntryContentStore();

function testScriptResource(name: string, code: string) {
  return {
    contentVersion: 2 as const,
    type: 'script' as const,
    content: {
      name, enabled: false, content: code, info: '', button: { enabled: true, buttons: [] }, data: {},
      export_with: { data: true, button: true },
    },
  };
}

function testRegexResource(name: string) {
  return {
    contentVersion: 2 as const,
    type: 'regex' as const,
    content: {
      id: '550e8400-e29b-41d4-a716-446655440000', scriptName: name, disabled: false, runOnEdit: false,
      findRegex: '/snow/gi', trimStrings: [], replaceString: 'Snow', placement: [1], substituteRegex: 0,
      minDepth: null, maxDepth: null, markdownOnly: false, promptOnly: false,
    },
  };
}

/** Attaches an already uploaded resource as a new entry, as the upload attach step does. */
async function attachTestResourceEntry(
  expectedRevision: number,
  resource: ReturnType<typeof testScriptResource> | ReturnType<typeof testRegexResource>,
  name: string,
) {
  const source = testEntryContent.store(resource as never);
  const seeded = await database.query(
    'select 1 from workshop_private_image_objects where private_object_id = $1',
    [source.privateObjectId],
  );
  if (seeded.rows.length === 0) {
    await seedTestEntryContentObjects(database, {
      profileId, packageRecordId, draftId, attachedEntryId: entryId,
      objects: testEntryContent.objects().filter((object) => object.source.blobId === source.blobId),
    });
  }
  const createdEntryId = `entry_${generateAuthoringId()}`;
  const attached = await mutateDraft({
    actor,
    draftId,
    expectedRevision,
    reduce(currentDraft) {
      const created = attachCreatedResourceEntry(currentDraft, {
        type: resource.type,
        metadata: { name, enabled: true, localId: null },
        source,
      }, { entryId: () => createdEntryId, regexId: () => '550e8400-e29b-41d4-a716-446655440000' });
      return {
        draft: created.draft,
        changedSlices: [{ kind: 'entry', itemKey: createdEntryId }, { kind: 'ordering', itemKey: '' }],
        identityDelta: { createdEntryIds: [createdEntryId], deletedEntryIds: [], createdAssetIds: [], deletedAssetIds: [] },
        result: createdEntryId,
      };
    },
  });
  if (!attached.ok) throw new Error('Expected the resource entry to attach');
  return Object.freeze({ entryId: createdEntryId, revision: attached.value.savedDraft.revision, source });
}

async function readEntryContentReference(privateObjectId: string) {
  const result = await database.query<{ reference_count: number; state: string; draft_references: number }>(`
    select object.reference_count::int, object.state::text,
      (select count(*)::int from workshop_draft_entry_content_references reference
        where reference.private_object_id = object.private_object_id) draft_references
    from workshop_private_image_objects object where object.private_object_id = $1
  `, [privateObjectId], { rowMode: 'object' });
  return result.rows[0];
}

function exactUtf8Text(prefix: string, byteLength: number): string {
  const remainingBytes = byteLength - workshopAuthoringTextByteLength(prefix);
  if (remainingBytes < 0) throw new Error('Fixture prefix exceeds its target byte length');
  const multibyteCharacters = Math.floor(remainingBytes / 3);
  return `${prefix}${'界'.repeat(multibyteCharacters)}${'x'.repeat(remainingBytes % 3)}`;
}

function createDraftAsset() {
  return {
    label: 'Snow',
    path: 'assets/snow.webp',
    blobId: assetBlobId,
    source: {
      kind: 'draft_private' as const,
      privateObjectId,
      blobId: assetBlobId,
    },
  };
}

function createInheritedDraftAsset() {
  return {
    label: 'Legacy snow',
    path: 'assets/legacy.webp',
    blobId: assetBlobId,
    source: {
      kind: 'inherited_release' as const,
      releaseId: inheritedReleaseId,
      assetId: inheritedAssetId,
      blobId: assetBlobId,
    },
  };
}

async function seedActivePrivateAssetReference(): Promise<void> {
  const peakReservationBytes = 1024
    + WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES;
  await database.exec(`
    begin;
    update workshop_profile_usage
    set private_blob_reserved_bytes = ${peakReservationBytes}
    where profile_id = '${profileId}';
    insert into workshop_image_upload_intents (
      upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
      environment, state, declared_byte_length, declared_media_type, reserved_bytes,
      private_object_id, upload_deadline_at, created_at, updated_at
    ) values (
      '${privateUploadIntentId}', '${privateClientRequestId}', '${profileId}',
      '${packageRecordId}', '${draftId}', 'preview', 'reserved', 1024, 'image/png',
      ${peakReservationBytes}, '${privateObjectId}', now() + interval '3 minutes', now(), now()
    );
    update workshop_image_upload_intents
    set state = 'processing', reserved_bytes = ${WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES},
        updated_at = now()
    where upload_intent_id = '${privateUploadIntentId}';
    update workshop_profile_usage
    set private_blob_reserved_bytes = ${WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES}
    where profile_id = '${profileId}';
    insert into workshop_private_image_objects (
      private_object_id, source_upload_intent_id, owner_profile_id, package_record_id,
      environment, pathname, blob_id, sha256, normalizer_version,
      width, height, byte_length, blur_data_url
    ) values (
      '${privateObjectId}', '${privateUploadIntentId}', '${profileId}',
      '${packageRecordId}', 'preview',
      'packages/${packageRecordId}/drafts/${draftId}/assets/${privateObjectId}/${'f'.repeat(64)}.webp',
      '${assetBlobId}', '${'f'.repeat(64)}', 'static-lossless-webp-v3', 64, 64, 4096
      , 'data:image/webp;base64,AAAA'
    );
    update workshop_profile_usage
    set private_blob_reserved_bytes = 0,
        unpublished_private_blob_bytes = unpublished_private_blob_bytes + 4096
    where profile_id = '${profileId}';
    update workshop_image_upload_intents
    set reserved_bytes = 0, quota_released_at = now(), updated_at = now()
    where upload_intent_id = '${privateUploadIntentId}';
    update workshop_private_image_objects
    set state = 'active', blob_url = 'https://private.example/${privateObjectId}',
        etag = 'image-etag', unreferenced_at = now(), updated_at = now()
    where private_object_id = '${privateObjectId}';
    update workshop_image_upload_intents
    set state = 'ready', ready_at = now(), updated_at = now()
    where upload_intent_id = '${privateUploadIntentId}';
    commit;
    begin;
    insert into workshop_draft_private_image_references (
      draft_id, asset_id, private_object_id, package_record_id
    ) values (
      '${draftId}', '${assetId.slice('asset_'.length)}',
      '${privateObjectId}', '${packageRecordId}'
    );
    update workshop_image_upload_intents
    set state = 'attached', attachment_fingerprint = '${'e'.repeat(64)}',
        attached_asset_id = '${assetId.slice('asset_'.length)}',
        attached_draft_revision = (
          select greatest(revision, 1)
          from workshop_authoring_drafts where draft_id = '${draftId}'
        ),
        attached_at = now(), updated_at = now()
    where upload_intent_id = '${privateUploadIntentId}';
    commit;
  `);
}

async function createDraftWithPrivateImage(): Promise<void> {
  await createInitialDraft();
  await expect(inTransaction((transaction) => applyDraftUpdate(
    transaction,
    { actor, draftId, expectedRevision: 0 },
    ({ lockedDraft }) => ({
      draft: {
        ...lockedDraft.draft,
        assets: { [assetId]: createDraftAsset() },
      },
      changedSlices: [{ kind: 'assets', itemKey: '' }],
      identityDelta: {
        createdEntryIds: [],
        deletedEntryIds: [],
        createdAssetIds: [assetId],
        deletedAssetIds: [],
      },
      result: undefined,
    }),
  ))).resolves.toMatchObject({ ok: true });
  await seedActivePrivateAssetReference();
}

/**
 * Seeds validation rows that also point at the Draft's private image: either
 * a snapshot source, or a Submission that retains the unpublished image
 * allocation once the Draft reference is gone.
 */
async function seedValidatedPrivateImage(
  holder: 'snapshot_source' | 'submission',
): Promise<void> {
  const [draft] = (await database.query<{ revision: number; contentHash: string }>(
    'select revision, content_hash "contentHash" from workshop_authoring_drafts where draft_id = $1',
    [draftId],
    { rowMode: 'object' },
  )).rows;
  if (!draft) throw new Error('Expected the authoring Draft row');
  await withReplicaFixtureWrites(database, async () => {
    await database.query(`
      insert into workshop_validation_snapshots (
        snapshot_id, package_record_id, work_item_id, draft_id, revision,
        source_draft_hash, snapshot_hash, content_envelope, payload_bytes,
        created_by_profile_id
      ) values ($1, $2, $3, $4, $5, $6, $7, '{"schemaVersion":1,"data":{}}'::jsonb, 1, $8)
    `, [
      validationSnapshotId, packageRecordId, workItemId, draftId, draft.revision,
      draft.contentHash, 'b'.repeat(64), profileId,
    ]);
    if (holder === 'snapshot_source') {
      await database.query(`
        insert into workshop_validation_snapshot_private_image_sources (
          snapshot_id, package_record_id, asset_id, private_object_id, blob_id
        ) values ($1, $2, $3, $4, $5)
      `, [
        validationSnapshotId, packageRecordId, assetId.slice('asset_'.length),
        privateObjectId, assetBlobId,
      ]);
      return;
    }
    const submittedPackageId = `mod:${publisherId}.snow`;
    await database.query(`
      insert into workshop_validation_runs (
        validation_run_id, snapshot_id, ruleset_version, status,
        report_envelope, report_hash,
        error_count, warning_count, info_count, submission_candidate_envelope,
        submission_content_hash, submission_payload_bytes,
        created_by_profile_id, deadline_at, started_at, completed_at
      ) values (
        $1, $2, 'workshop-v1', 'completed',
        '{"schemaVersion":1,"data":{}}'::jsonb, $3, 0, 0, 0,
        '{"schemaVersion":1,"data":{}}'::jsonb, $4, 1, $5,
        now() + interval '1 minute', now(), now()
      )
    `, [
      validationRunId, validationSnapshotId, 'd'.repeat(64),
      draft.contentHash, profileId,
    ]);
    await database.query(`
      insert into workshop_submissions (
        submission_id, package_record_id, package_id, work_item_id,
        validation_run_id, content_hash, review_queue_summary_envelope,
        version, submitted_by_profile_id
      ) values ($1, $2, $3, $4, $5, $6, $7::jsonb, '1.0.0', $8)
    `, [
      submissionId, packageRecordId, submittedPackageId, workItemId,
      validationRunId, draft.contentHash,
      JSON.stringify({
        schemaVersion: 1,
        data: { packageId: submittedPackageId, version: '1.0.0' },
      }),
      profileId,
    ]);
    await database.query(`
      insert into workshop_submission_private_image_references (
        submission_id, asset_id, private_object_id, blob_id
      ) values ($1, $2, $3, $4)
    `, [submissionId, assetId.slice('asset_'.length), privateObjectId, assetBlobId]);
    // As after submission, the Submission alone retains the allocated image.
    await database.query(
      'delete from workshop_draft_private_image_references where draft_id = $1',
      [draftId],
    );
    await database.query(`
      update workshop_private_image_objects
      set reference_count = 1, mutable_reference_count = 0, unreferenced_at = null
      where private_object_id = $1
    `, [privateObjectId]);
  });
}

async function readPrivateImageAfterPackageDeletion() {
  const result = await database.query<{
    package_record_id: string | null;
    reference_count: number;
    mutable_reference_count: number;
    allocations: number;
    snapshot_sources: number;
    gc_outboxes: number;
  }>(`
    select o.package_record_id, o.reference_count, o.mutable_reference_count,
      (select count(*)::int from workshop_unpublished_private_image_allocations) allocations,
      (select count(*)::int from workshop_validation_snapshot_private_image_sources) snapshot_sources,
      (select count(*)::int from workshop_cleanup_outbox
        where topic = 'asset_gc' and aggregate_id = o.private_object_id) gc_outboxes
    from workshop_private_image_objects o
    where o.private_object_id = $1
  `, [privateObjectId], { rowMode: 'object' });
  return result.rows[0];
}

async function readPrivateAssetState() {
  const result = await database.query<{
    revision: bigint;
    content_hash: string;
    unpublished_private_blob_bytes: bigint;
    reference_count: number;
    unreferenced_at: Date | null;
    quota_released_at: Date | null;
    reference_rows: bigint;
  }>(`
    select draft.revision, draft.content_hash, usage.unpublished_private_blob_bytes,
      object.reference_count, object.unreferenced_at, object.quota_released_at,
      (select count(*) from workshop_draft_private_image_references
        where draft_id = $1 and asset_id = $2) as reference_rows
    from workshop_authoring_drafts draft
    cross join workshop_profile_usage usage
    cross join workshop_private_image_objects object
    where draft.draft_id = $1 and usage.profile_id = $3
      and object.private_object_id = $4
  `, [draftId, assetId.slice('asset_'.length), profileId, privateObjectId], {
    rowMode: 'object',
  });
  const state = result.rows[0];
  if (!state) throw new Error('Private asset state query returned no row');
  return {
    revision: Number(state.revision),
    contentHash: state.content_hash,
    unpublishedPrivateBlobBytes: Number(state.unpublished_private_blob_bytes),
    referenceCount: Number(state.reference_count),
    unreferencedAt: state.unreferenced_at,
    quotaReleasedAt: state.quota_released_at,
    referenceRows: Number(state.reference_rows),
  };
}

async function createDraftWithSharedAsset() {
  await createInitialDraft();
  let revision = 0;
  for (const type of ['worldbook', 'character'] as const) {
    const created = await inTransaction((transaction) => createWorkshopDraftEntry(
      actor,
      transaction,
      {
        schemaVersion: 1,
        data: { draftId, expectedRevision: revision, type, label: `Snow ${type}` },
      },
      sectionMutationOptions,
    ));
    revision = created.revision;
  }
  revision = (await attachTestResourceEntry(revision, testRegexResource('Snow regex'), 'Snow regex')).revision;
  const attached = await mutateDraft({
    actor,
    draftId,
    expectedRevision: revision,
    reduce(currentDraft) {
      const entries = { ...currentDraft.entries };
      for (const currentEntryId of [entryId, otherEntryId]) {
        const entry = entries[currentEntryId];
        if (!entry || !isWorkshopEntityEntry(entry)) throw new Error('Expected an entity entry');
        entries[currentEntryId] = {
          ...entry,
          content: {
            ...entry.content,
            worldbook: {
              ...entry.content.worldbook,
              content: '![Shared snow](assets/snow.webp)',
            },
            images: [{ assetId, theme: 'winter', tags: ['snow'], comment: 'Shared snow' }],
          },
        };
      }
      return {
        draft: {
          ...currentDraft,
          entries,
          assets: { ...currentDraft.assets, [assetId]: createDraftAsset() },
        },
        changedSlices: [
          { kind: 'entry', itemKey: entryId },
          { kind: 'entry', itemKey: otherEntryId },
          { kind: 'assets', itemKey: '' },
        ],
        identityDelta: {
          createdEntryIds: [], deletedEntryIds: [], createdAssetIds: [assetId], deletedAssetIds: [],
        },
        result: null,
      };
    },
  });
  if (!attached.ok) throw new Error('Expected a Draft with its shared asset attached');
  await seedActivePrivateAssetReference();
}

async function readBulkDeletionState() {
  const entryIdentities = await database.query(
    'select * from workshop_package_entry_identities where package_record_id = $1 order by entry_id',
    [packageRecordId],
  );
  const assetIdentities = await database.query(
    'select * from workshop_package_asset_identities where package_record_id = $1 order by asset_id',
    [packageRecordId],
  );
  const quota = await database.query<{ unpublished_content_bytes: bigint }>(
    'select unpublished_content_bytes from workshop_profile_usage where profile_id = $1',
    [profileId],
  );
  return {
    draft: await readDraft(),
    privateAsset: await readPrivateAssetState(),
    entryIdentities: entryIdentities.rows,
    assetIdentities: assetIdentities.rows,
    contentBytes: Number(quota.rows[0]?.unpublished_content_bytes),
  };
}

function initialPackageDraftRecord() {
  return {
    actor,
    type: 'mod' as const,
    slug: 'snow',
    clientRequestId: privateClientRequestId,
    creationCommandHash: workshopCreationCommandHash({
      kind: 'initial_package',
      packageType: 'mod',
      displayName: 'Snow',
      slug: 'snow',
    }),
    packageRecordId,
    workItemId,
    draftId,
    encodedDraft: encodeAuthoringDraftForStorage(createBlankAuthoringDraft('Snow')),
  };
}

async function readInitialAggregateState() {
  const result = await database.query<{
    packages: number;
    workflows: number;
    drafts: number;
    creationIntents: number;
    usageRows: number;
    unpublishedContentBytes: bigint;
  }>(`
    select
      (select count(*)::int from workshop_packages) as packages,
      (select count(*)::int from workshop_package_version_workflows) as workflows,
      (select count(*)::int from workshop_authoring_drafts) as drafts,
      (select count(*)::int from workshop_package_creation_intents) as "creationIntents",
      (select count(*)::int from workshop_profile_usage where profile_id = $1) as "usageRows",
      coalesce((
        select unpublished_content_bytes from workshop_profile_usage where profile_id = $1
      ), 0) as "unpublishedContentBytes"
  `, [profileId], { rowMode: 'object' });
  const state = result.rows[0];
  if (!state) throw new Error('Workshop aggregate state query returned no row');
  return {
    packages: Number(state.packages),
    workflows: Number(state.workflows),
    drafts: Number(state.drafts),
    creationIntents: Number(state.creationIntents),
    usageRows: Number(state.usageRows),
    unpublishedContentBytes: Number(state.unpublishedContentBytes),
  };
}

type CleanupObjectFixture = 'none' | 'artifact' | 'asset_planned' | 'asset_written';

function canonicalHash(value: unknown): string {
  return createHash('sha256')
    .update(requireCanonicalJson(value), 'utf8')
    .digest('hex');
}

async function seedPublicationCleanupSource(objectFixture: CleanupObjectFixture) {
  const includeObject = objectFixture !== 'none';
  const approvalDecisionId = '01890d57-02d8-7cc1-98a1-123456789adb';
  const submissionId = '01890d57-02d8-7cc1-98a1-123456789adc';
  const snapshotId = '01890d57-02d8-7cc1-98a1-123456789add';
  const validationRunId = '01890d57-02d8-7cc1-98a1-123456789ade';
  const snapshotHash = '1'.repeat(64);
  const reportHash = '3'.repeat(64);
  const contentHash = '4'.repeat(64);
  const objectInventoryHash = '6'.repeat(64);
  const packageId = `mod:${publisherId}.snow`;
  const approvalCatalog = {
    schemaVersion: 1 as const,
    data: { cardManifests: [], packages: [] },
  };
  const publicationInput = publicationBuildPlanCodec.encode({
    configuration: 'configured',
    plannedReleaseId,
    sourceLineage: {
      releasePublicationId,
      approvalDecisionId,
      submissionId,
      packageRecordId,
      workItemId,
      snapshotId,
      snapshotHash,
      validationRunId,
      rulesetVersion: 'rules-v1',
      reportHash,
      contentHash,
      packageId,
      version: '1.0.0',
      baseReleaseId: null,
    },
    environment: 'preview',
    trustDomain: 'preview',
    keyId: 'preview-key',
    buildProfile: PUBLICATION_BUILD_PROFILE_V1,
    publicStoreIdentity: 'workshop-preview-blob-public',
    publicOrigin: 'https://public.example',
    approvalCatalog,
    approvalCatalogHash: canonicalHash(approvalCatalog),
    frozenAt: '2026-07-19T00:00:00.000Z',
  });
  const buildPlanHash = canonicalHash(publicationInput);
  const cleanupAssetSha256 = 'a'.repeat(64);
  const cleanupAssetBlobId = `sha256:${cleanupAssetSha256}`;
  const artifactSha256 = 'c'.repeat(64);
  const artifactByteLength = 1_024;
  const pathname = objectFixture.startsWith('asset_')
    ? `packages/${packageRecordId}/releases/1.0.0/assets/${cleanupAssetSha256}.webp`
    : `packages/${packageRecordId}/releases/1.0.0/artifact.dymod`;
  const objectUrl = `https://public.example/${pathname}`;
  const objectDownloadUrl = `${objectUrl}?download=1`;

  await withReplicaFixtureWrites(database, async () => {
    await database.query(`
      insert into workshop_release_publications (
        release_publication_id, approval_decision_id, submission_id, package_record_id,
        version, status, planned_release_id, input_envelope, input_hash,
        object_plan_count, object_plan_hash, object_plan_sealed_at
      ) values (
        $1, $2, $3, $4, '1.0.0', 'failed', $5, $6::jsonb, $7, $8, $9,
        case when $10::boolean then statement_timestamp() else null end
      )
    `, [
      releasePublicationId,
      approvalDecisionId,
      submissionId,
      packageRecordId,
      plannedReleaseId,
      JSON.stringify(publicationInput),
      buildPlanHash,
      includeObject ? 1 : null,
      includeObject ? objectInventoryHash : null,
      includeObject,
    ]);
    await database.query(`
      insert into workshop_publication_attempts (
        attempt_id, release_publication_id, reason, initiated_by_profile_id, status,
        failure_envelope, failure_hash, started_at, finished_at
      ) values (
        $1, $2, 'initial', $3, 'failed',
        '{"schemaVersion":1,"data":{"code":"BUILD_FAILED"}}'::jsonb, $4,
        statement_timestamp(), statement_timestamp()
      )
    `, [
      publicationAttemptId,
      releasePublicationId,
      profileId,
      '8'.repeat(64),
    ]);
    if (objectFixture.startsWith('asset_')) {
      await testDatabase.database.query(`
        insert into workshop_package_asset_identities (asset_id, package_record_id)
        values ($1, $2)
      `, [cleanupAssetId, packageRecordId]);
      const status = objectFixture === 'asset_written' ? 'written' : 'planned';
      await testDatabase.database.query(`
        insert into workshop_release_publication_objects (
          object_id, release_publication_id, ordinal, build_plan_hash,
          object_inventory_hash, package_record_id, version, kind, asset_id,
          environment, store_identity, public_origin, pathname, blob_id, sha256,
          byte_length, normalizer_version, mime_type, width, height, blur_data_url, status,
          url, download_url, etag, content_type, written_at,
          updated_by_attempt_id
        ) values (
          $1, $2, 0, $3, $4, $5, '1.0.0', 'asset', $6, 'preview',
          'workshop-preview-blob-public', 'https://public.example', $7, $8, $9,
          12345, 'static-lossless-webp-v3', 'image/webp', 640, 960,
          'data:image/webp;base64,AAAA',
          $10::workshop_publication_object_status,
          case when $10 = 'written' then $11 else null end,
          case when $10 = 'written' then $12 else null end,
          case when $10 = 'written' then 'asset-etag' else null end,
          case when $10 = 'written' then 'image/webp' else null end,
          case when $10 = 'written' then statement_timestamp() else null end,
          $13
        )
      `, [
        publicationObjectId,
        releasePublicationId,
        buildPlanHash,
        objectInventoryHash,
        packageRecordId,
        cleanupAssetId,
        pathname,
        cleanupAssetBlobId,
        cleanupAssetSha256,
        status,
        objectUrl,
        objectDownloadUrl,
        publicationAttemptId,
      ]);
    } else if (objectFixture === 'artifact') {
      const manifest = {
        schemaVersion: 1 as const,
        payload: {
          package: {
            type: 'mod' as const,
            id: packageId,
            name: `${publisherId}.snow`,
            version: '1.0.0',
            displayName: 'Snow',
            publisherId,
          },
          dependencies: { 'daoyuan.core': '^5.2.0' },
          conflicts: {},
          entries: {
            [entryId]: {
              type: 'worldbook' as const,
              path: `worldbooks/${entryId}.json`,
              defaultEnabled: true,
            },
          },
          ordering: {
            worldbookOrder: [entryId],
            regexOrder: [],
            styleOrder: [],
          },
          files: [{
            path: `worldbooks/${entryId}.json`,
            sha256: 'e'.repeat(64),
            byteLength: 128,
          }],
          assets: {},
          blobs: [],
        },
        signature: {
          algorithm: 'Ed25519' as const,
          keyId: 'preview-key',
          value: 'A'.repeat(86),
        },
      };
      const manifestJson = requireCanonicalJson(manifest);
      const buildEnvelope = publicationBuildCodec.encode({
        buildId: publicationBuildId,
        releasePublicationId,
        buildPlan: publicationInput,
        buildPlanHash,
        buildProfileHash: canonicalHash(PUBLICATION_BUILD_PROFILE_V1),
        objectInventoryHash,
        artifactObjectId: publicationObjectId,
        assetObjectIds: [],
        signedManifest: {
          manifest,
          sha256: canonicalHash(manifest),
          byteLength: Buffer.byteLength(manifestJson, 'utf8'),
          signature: {
            algorithm: 'Ed25519',
            keyId: 'preview-key',
            trustDomain: 'preview',
          },
        },
        artifact: { sha256: artifactSha256, byteLength: artifactByteLength },
        verification: 'hostile_reader_verified',
        builtAt: '2026-07-19T00:01:00.000Z',
      });
      await database.query(`
        insert into workshop_release_publication_objects (
          object_id, release_publication_id, ordinal, build_plan_hash,
          object_inventory_hash, package_record_id, version, kind,
          environment, store, store_identity, public_origin, pathname,
          sha256, byte_length, mime_type, status,
          updated_by_attempt_id
        ) values (
          $1, $2, 0, $3, $4, $5, '1.0.0', 'artifact', 'preview',
          'private', 'workshop-preview-blob-private', 'https://public.example', $6,
          $7, $8, $9, 'planned', $10
        )
      `, [
        publicationObjectId,
        releasePublicationId,
        buildPlanHash,
        objectInventoryHash,
        packageRecordId,
        pathname,
        artifactSha256,
        artifactByteLength,
        DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
        publicationAttemptId,
      ]);
      await database.query(`
        insert into workshop_publication_builds (
          build_id, release_publication_id, planned_release_id, attempt_id,
          artifact_object_id, build_plan_hash,
          build_profile_hash, object_inventory_hash, build_envelope, build_hash,
          built_at, created_at
        ) values (
          $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid,
          $6::text, $7::text, $8::text,
          $9::jsonb, $10::text, '2026-07-19T00:01:00.000Z',
          '2026-07-19T00:01:00.000Z'
        )
      `, [
        publicationBuildId,
        releasePublicationId,
        plannedReleaseId,
        publicationAttemptId,
        publicationObjectId,
        buildPlanHash,
        canonicalHash(PUBLICATION_BUILD_PROFILE_V1),
        objectInventoryHash,
        JSON.stringify(buildEnvelope),
        canonicalHash(buildEnvelope),
      ]);
    }
  });

  return {
    approvalDecisionId,
    submissionId,
    buildPlanHash,
    objectInventoryHash,
    packageId,
    pathname,
    cleanupAssetSha256,
    cleanupAssetBlobId,
    objectUrl,
    objectDownloadUrl,
  };
}

const sharedImageBytes = Buffer.from('package-shared publication image', 'utf8');
const sharedImageSha256 = createHash('sha256').update(sharedImageBytes).digest('hex');
const sharedImagePathname = `packages/${packageRecordId}/assets/${sharedImageSha256}.webp`;
const sharedImageUrl = `https://public.example/${sharedImagePathname}`;
const sharedImageSources = [
  {
    releasePublicationId,
    attemptId: publicationAttemptId,
    objectId: publicationObjectId,
    plannedReleaseId,
    approvalDecisionId: '01890d57-02d8-7cc1-98a1-123456789af1',
    submissionId: '01890d57-02d8-7cc1-98a1-123456789af2',
    version: '1.0.0',
  },
  {
    releasePublicationId: '01890d57-02d8-7cc1-98a1-123456789af3',
    attemptId: '01890d57-02d8-7cc1-98a1-123456789af4',
    objectId: '01890d57-02d8-7cc1-98a1-123456789af5',
    plannedReleaseId: '01890d57-02d8-7cc1-98a1-123456789af6',
    approvalDecisionId: '01890d57-02d8-7cc1-98a1-123456789af7',
    submissionId: '01890d57-02d8-7cc1-98a1-123456789af8',
    version: '1.1.0',
  },
] as const;

/**
 * Two failed publications of the never-released package, 1.0.0 and 1.1.0,
 * whose plans froze compiler profile v4: 1.0.0 stored the image at its
 * package-shared key and 1.1.0 adopted that verified object.
 */
async function seedSharedImagePublications(): Promise<void> {
  const approvalCatalog = { schemaVersion: 1 as const, data: { cardManifests: [], packages: [] } };
  await withReplicaFixtureWrites(database, async () => {
    await database.query(`
      insert into workshop_package_asset_identities (asset_id, package_record_id)
      values ($1, $2)
    `, [cleanupAssetId, packageRecordId]);
    for (const source of sharedImageSources) {
      const input = publicationBuildPlanCodec.encode({
        configuration: 'configured',
        plannedReleaseId: source.plannedReleaseId,
        sourceLineage: {
          releasePublicationId: source.releasePublicationId,
          approvalDecisionId: source.approvalDecisionId,
          submissionId: source.submissionId,
          packageRecordId,
          workItemId,
          snapshotId: '01890d57-02d8-7cc1-98a1-123456789add',
          snapshotHash: '1'.repeat(64),
          validationRunId: '01890d57-02d8-7cc1-98a1-123456789ade',
          rulesetVersion: 'rules-v1',
          reportHash: '3'.repeat(64),
          contentHash: '4'.repeat(64),
          packageId: `mod:${publisherId}.snow`,
          version: source.version,
          baseReleaseId: null,
        },
        environment: 'preview',
        trustDomain: 'preview',
        keyId: 'preview-key',
        buildProfile: PUBLICATION_BUILD_PROFILE_V4,
        publicStoreIdentity: 'workshop-preview-blob-public',
        publicOrigin: 'https://public.example',
        approvalCatalog,
        approvalCatalogHash: canonicalHash(approvalCatalog),
        frozenAt: '2026-07-19T00:00:00.000Z',
      });
      const inputHash = canonicalHash(input);
      await database.query(`
        insert into workshop_release_publications (
          release_publication_id, approval_decision_id, submission_id, package_record_id,
          version, status, planned_release_id, input_envelope, input_hash,
          object_plan_count, object_plan_hash, object_plan_sealed_at
        ) values ($1, $2, $3, $4, $5, 'failed', $6, $7::jsonb, $8, 1, $9, statement_timestamp())
      `, [
        source.releasePublicationId, source.approvalDecisionId, source.submissionId, packageRecordId,
        source.version, source.plannedReleaseId, JSON.stringify(input), inputHash, '6'.repeat(64),
      ]);
      await database.query(`
        insert into workshop_publication_attempts (
          attempt_id, release_publication_id, reason, initiated_by_profile_id, status,
          failure_envelope, failure_hash, started_at, finished_at
        ) values (
          $1, $2, 'initial', $3, 'failed',
          '{"schemaVersion":1,"data":{"code":"REGISTRY_FAILED"}}'::jsonb, $4,
          statement_timestamp(), statement_timestamp()
        )
      `, [source.attemptId, source.releasePublicationId, profileId, '8'.repeat(64)]);
      await database.query(`
        insert into workshop_release_publication_objects (
          object_id, release_publication_id, ordinal, build_plan_hash,
          object_inventory_hash, package_record_id, version, kind, asset_id,
          environment, store_identity, public_origin, pathname, blob_id, sha256,
          byte_length, normalizer_version, mime_type, width, height, blur_data_url, status,
          url, download_url, etag, content_type, written_at, verified_at,
          updated_by_attempt_id
        ) values (
          $1, $2, 0, $3, $4, $5, $6, 'asset', $7, 'preview',
          'workshop-preview-blob-public', 'https://public.example', $8, $9, $10,
          $11, 'static-lossless-webp-v3', 'image/webp', 640, 960,
          'data:image/webp;base64,AAAA', 'verified', $12, $13, 'shared-image-etag', 'image/webp',
          statement_timestamp(), statement_timestamp(), $14
        )
      `, [
        source.objectId, source.releasePublicationId, inputHash, '6'.repeat(64), packageRecordId,
        source.version, cleanupAssetId, sharedImagePathname, `sha256:${sharedImageSha256}`,
        sharedImageSha256, sharedImageBytes.byteLength, sharedImageUrl,
        workshopPublicDownloadUrl(sharedImageUrl), source.attemptId,
      ]);
    }
  });
}

type RegistryReservationFixture = Readonly<{
  requestStatus: 'pending' | 'running' | 'failed' | 'succeeded';
  snapshotStatus?: 'building' | 'ready' | 'published' | 'failed';
  objectStatus?: 'planned' | 'written' | 'verified';
  /** An object the same publication planned, which keeps its attempt. */
  publicationObject?: CleanupObjectFixture;
}>;

async function seedRegistryReservation(fixture: RegistryReservationFixture) {
  const publicationObject = fixture.publicationObject ?? 'none';
  const publication = await seedPublicationCleanupSource(publicationObject);
  const packageId = publication.packageId;
  const publisher = {
    publisherId,
    currentDisplayName: 'Test Publisher',
    currentAvatarUrl: null,
  } as const;
  const pathname = `packages/${packageRecordId}/releases/1.0.0/release-document.json`;
  const release = {
    version: '1.0.0',
    availability: 'available' as const,
    displayName: 'Snow',
    summary: 'Authoring cleanup fixture.',
    tags: ['story'] as ['story'],
    publishedAt: '2026-07-19T00:00:00.000Z',
    contentVersion: 1,
    counts: {
      openingPresets: 0,
      dependencies: 1,
      conflicts: 0,
      worldbookEntries: 1,
      characterEntries: 0,
      regexEntries: 0,
      scriptEntries: 0,
      styles: 0,
      assets: 0,
    },
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
    conflicts: {},
    thumbnail: null,
    releaseDocument: {
      pathname,
      sha256: 'd'.repeat(64),
      byteLength: 128,
      mediaType: 'application/json' as const,
    },
    artifact: {
      sha256: 'c'.repeat(64),
      byteLength: 1,
      mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
    },
  };
  const sourceEnvelope = registrySnapshotPublicationSourceCodec.encode({
    kind: 'release_published',
    releasePublicationId,
    plannedReleaseId,
    package: {
      packageRecordId,
      packageId,
      type: 'mod',
      publisher,
    },
    release,
    targetPackage: {
      packageId,
      type: 'mod',
      availability: 'available',
      publisher,
      releases: [release],
    },
    publisherAuthority: {
      type: 'mod',
      publisher: {
        publisherId,
        publicProjectionRevision: 0,
        publicProjectionChangedAt: release.publishedAt,
      },
    },
  });
  const sourceHash = canonicalHash(sourceEnvelope);
  const objectStatus = fixture.objectStatus ?? 'planned';
  const objectUrl = `https://public.example/${pathname}`;
  const requestFailure = fixture.requestStatus === 'failed'
    ? { schemaVersion: 1, data: { code: 'REGISTRY_FAILED' } }
    : null;
  const snapshotFailure = fixture.snapshotStatus === 'failed'
    ? { schemaVersion: 1, data: { code: 'SNAPSHOT_FAILED' } }
    : null;

  await withReplicaFixtureWrites(database, async () => {
    if (publicationObject === 'none') {
      await database.query(
        'delete from workshop_publication_attempts where attempt_id = $1',
        [publicationAttemptId],
      );
    }
    await database.query(`
      insert into workshop_registry_publication_requests (
        request_id, environment, trust_domain, kind, idempotency_key,
        package_record_id, release_publication_id, planned_release_id,
        source_availability_revision, source_changed_at, source_envelope, source_hash,
        status, allocated_generation, failure_envelope, failure_hash, completed_at
      ) values (
        $1, 'preview', 'preview', 'release_published', 'release:${plannedReleaseId}',
        $2, $3, $4, 0, statement_timestamp(), $5::jsonb, $6,
        $7::workshop_registry_request_status,
        case when $7 in ('running', 'succeeded') then 1 else null end,
        $8::jsonb, case when $7 = 'failed' then $9 else null end,
        case when $7 in ('failed', 'succeeded') then statement_timestamp() else null end
      )
    `, [
      registryRequestId,
      packageRecordId,
      releasePublicationId,
      plannedReleaseId,
      JSON.stringify(sourceEnvelope),
      sourceHash,
      fixture.requestStatus,
      requestFailure === null ? null : JSON.stringify(requestFailure),
      requestFailure === null ? null : canonicalHash(requestFailure),
    ]);
    await database.query(`
      insert into workshop_registry_objects (
        object_id, environment, trust_domain, store_identity, kind,
        release_publication_id, planned_release_id, pathname,
        canonical_sha256, canonical_byte_length, representation_sha256,
        representation_byte_length, media_type, status, url, etag, written_at,
        verified_at
      ) values (
        $1, 'preview', 'preview', 'workshop-preview-blob-public', 'release_document',
        $2, $3, $4, $5, 128, $5, 128, 'application/json',
        $6::workshop_registry_object_status,
        case when $6 = 'planned' then null else $7 end,
        case when $6 = 'planned' then null else 'registry-etag' end,
        case when $6 = 'planned' then null else statement_timestamp() end,
        case when $6 = 'verified' then statement_timestamp() else null end
      )
    `, [
      registryObjectId,
      releasePublicationId,
      plannedReleaseId,
      pathname,
      'd'.repeat(64),
      objectStatus,
      objectUrl,
    ]);
    if (fixture.snapshotStatus !== undefined) {
      const descriptorCreatedAt = '2026-07-20T00:00:00.000Z';
      const descriptorExpiresAt = '2026-07-27T00:00:00.000Z';
      const descriptor = ['ready', 'published'].includes(
        fixture.snapshotStatus,
      ) ? {
          schemaVersion: 1,
          trustDomain: 'preview',
          generation: '1',
          indexPath: `workshop-static/registry/v1/indexes/${'e'.repeat(64)}.json`,
          indexSha256: 'e'.repeat(64),
          indexByteLength: 128,
          createdAt: descriptorCreatedAt,
          expiresAt: descriptorExpiresAt,
          signature: {
            algorithm: 'Ed25519',
            keyId: 'preview-key',
            value: `${'A'.repeat(85)}A`,
          },
        } : null;
      await database.query(`
        insert into workshop_registry_snapshots (
          snapshot_id, request_id, environment, trust_domain, generation, source_hash,
          index_object_id, status,
          descriptor_envelope, descriptor_hash, published_pointer_etag,
          objects_verified_at, published_at,
          failed_at, failure_envelope, failure_hash
        ) values (
          $1, $2, 'preview', 'preview', 1, $3, $4,
          $5::workshop_registry_snapshot_status, $6::jsonb,
          case when $6::jsonb is null then null else $7 end,
          case when $5 = 'published' then 'current-etag' else null end,
          case when $5 in ('ready', 'published') then statement_timestamp() else null end,
          case when $5 = 'published' then statement_timestamp() else null end,
          case when $5 = 'failed' then statement_timestamp() else null end,
          $8::jsonb, case when $5 = 'failed' then $9 else null end
        )
      `, [
        registrySnapshotId,
        registryRequestId,
        sourceHash,
        registryIndexObjectId,
        fixture.snapshotStatus,
        descriptor === null ? null : JSON.stringify(descriptor),
        descriptor === null ? null : canonicalHash(descriptor),
        snapshotFailure === null ? null : JSON.stringify(snapshotFailure),
        snapshotFailure === null ? null : canonicalHash(snapshotFailure),
      ]);
      if (fixture.snapshotStatus === 'published') {
        await database.query(`
          insert into workshop_registry_heads (trust_domain, snapshot_id, revision)
          values ('preview', $1, 0)
        `, [registrySnapshotId]);
      }
    }
  });
  return { publication, pathname, objectUrl };
}

describe('Drizzle Workshop authoring persistence', () => {
  it('lets administrators maintain another author MOD without transferring quota or attribution', async () => {
    await createDraftWithSharedAsset();
    const admin: WorkshopActor = { ...otherActor, roles: ['admin'] };
    const before = await readDraft();
    const command = {
      schemaVersion: 1 as const,
      data: {
        draftId,
        expectedRevision: before.revision,
        dependencies: { 'daoyuan.core': '^5.3.0' },
        conflicts: { 'dlc:daoyuan.snow': '^1.0.0' },
      },
    };
    const options = { relationCatalog: { areAvailableTargets: async () => true } };
    const saved = await inTransaction((transaction) => updateWorkshopDraftRelations(
      admin, transaction, command, options,
    ));
    await expect(inTransaction((transaction) => updateWorkshopDraftRelations(
      actor, transaction, command, options,
    ))).rejects.toMatchObject({ code: 'DRAFT_REVISION_CONFLICT' });

    const current = await readDraft();
    expect(current).toMatchObject({
      ownerProfileId: profileId,
      revision: saved.revision,
      draft: { dependencies: command.data.dependencies, conflicts: command.data.conflicts },
    });
    const { rows } = await database.query(`
      select package.owner_profile_id, package.publisher_id,
        draft.created_by_profile_id, draft.updated_by_profile_id,
        allocation.content_owner_profile_id,
        usage.unpublished_content_bytes, admin_usage.unpublished_content_bytes as admin_bytes,
        object.owner_profile_id as resource_owner
      from workshop_packages package
      join workshop_authoring_drafts draft on draft.draft_id = $2
      join workshop_unpublished_quota_allocations allocation using (package_record_id)
      join workshop_profile_usage usage on usage.profile_id = package.owner_profile_id
      join workshop_profile_usage admin_usage on admin_usage.profile_id = $3
      join workshop_private_image_objects object using (package_record_id)
      where package.package_record_id = $1 and object.private_object_id = $4
    `, [packageRecordId, draftId, otherProfileId, privateObjectId]);
    expect(rows).toEqual([{
      owner_profile_id: profileId,
      publisher_id: publisherId,
      created_by_profile_id: profileId,
      updated_by_profile_id: otherProfileId,
      content_owner_profile_id: profileId,
      unpublished_content_bytes: saved.payloadBytes,
      admin_bytes: 0,
      resource_owner: profileId,
    }]);
    await expect(inTransaction((transaction) => deleteWorkshopUnpublishedPackage(
      admin, transaction, { schemaVersion: 1, data: { packageRecordId } },
    ))).rejects.toMatchObject({ code: 'PACKAGE_NOT_FOUND' });
  });

  it('creates the actor-owned package, workflow, blank Draft and quota atomically', async () => {
    await expect(createInitialDraft()).resolves.toEqual({
      packageRecordId,
      packageId: `mod:${publisherId}.snow`,
      workItemId,
      draftId,
      revision: 0,
    });
    await expect(readDraft()).resolves.toMatchObject({
      packageRecordId,
      revision: 0,
      draft: { version: '1.0.0', displayName: 'Snow' },
    });
    const usage = await database.query<{ unpublished_content_bytes: bigint }>(
      'select unpublished_content_bytes from workshop_profile_usage where profile_id = $1',
      [profileId],
      { rowMode: 'object' },
    );
    expect(Number(usage.rows[0]?.unpublished_content_bytes)).toBeGreaterThan(0);
  });

  it('replays one initial creation without duplicating its aggregate or quota', async () => {
    const created = await createInitialDraft();
    const retryIds = [
      '019b1022-8a8e-7a86-96e8-3d458ac39610',
      '019b1022-8a8e-7a86-96e8-3d458ac39611',
      '019b1022-8a8e-7a86-96e8-3d458ac39612',
    ][Symbol.iterator]();

    await expect(inTransaction((transaction) => createWorkshopPackageDraft(
      actor,
      transaction,
      'mod',
      createCommand,
      () => retryIds.next().value!,
    ))).resolves.toEqual(created);

    await expect(readInitialAggregateState()).resolves.toMatchObject({
      packages: 1,
      workflows: 1,
      drafts: 1,
      creationIntents: 1,
      usageRows: 1,
    });
    const allocations = await database.query<{ count: number }>(`
      select count(*)::int as count from workshop_unpublished_quota_allocations
    `, [], { rowMode: 'object' });
    expect(allocations.rows[0]?.count).toBe(1);
  });

  it('converges concurrent initial creation retries on the original result', async () => {
    const create = (generatedIds: readonly [string, string, string]) => {
      const ids = generatedIds[Symbol.iterator]();
      return inTransaction((transaction) => createWorkshopPackageDraft(
        actor,
        transaction,
        'mod',
        createCommand,
        () => ids.next().value!,
      ));
    };
    const [left, right] = await Promise.all([
      create([
        packageRecordId,
        workItemId,
        draftId,
      ]),
      create([
        '019b1022-8a8e-7a86-96e8-3d458ac39613',
        '019b1022-8a8e-7a86-96e8-3d458ac39614',
        '019b1022-8a8e-7a86-96e8-3d458ac39615',
      ]),
    ]);

    expect(right).toEqual(left);
    await expect(readInitialAggregateState()).resolves.toMatchObject({
      packages: 1,
      workflows: 1,
      drafts: 1,
      creationIntents: 1,
    });
  });

  it('rejects reuse of an initial creation request for different input', async () => {
    await createInitialDraft();
    const retryIds = [
      '019b1022-8a8e-7a86-96e8-3d458ac39616',
      '019b1022-8a8e-7a86-96e8-3d458ac39617',
      '019b1022-8a8e-7a86-96e8-3d458ac39618',
    ][Symbol.iterator]();

    await expect(inTransaction((transaction) => createWorkshopPackageDraft(
      actor,
      transaction,
      'mod',
      {
        ...createCommand,
        data: { ...createCommand.data, displayName: 'Different Snow' },
      },
      () => retryIds.next().value!,
    ))).rejects.toMatchObject({ code: 'CREATE_REQUEST_CONFLICT' });
    await expect(readInitialAggregateState()).resolves.toMatchObject({
      packages: 1,
      workflows: 1,
      drafts: 1,
      creationIntents: 1,
    });
  });

  it.each([
    {
      failure: 'usage disappears after package insertion',
      code: 'PROFILE_USAGE_NOT_FOUND',
      mutateUsage: 'delete from workshop_profile_usage where profile_id = new.owner_profile_id;',
    },
    {
      failure: 'locked quota recheck exceeds the limit',
      code: 'MUTABLE_DRAFT_QUOTA_EXCEEDED',
      mutateUsage: `update workshop_profile_usage
        set unpublished_content_bytes = ${WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES}
        where profile_id = new.owner_profile_id;`,
    },
  ])('rolls the package savepoint back when $failure', async ({ mutateUsage, code }) => {
    await database.exec(`
      create function workshop_test_fail_package_insert()
      returns trigger language plpgsql as $$
      begin
        ${mutateUsage}
        return new;
      end;
      $$;
      create trigger workshop_test_fail_package_insert
      after insert on workshop_packages
      for each row execute function workshop_test_fail_package_insert();
    `);
    await expect(inTransaction((transaction) => persistWorkshopPackageDraft(
      transaction, initialPackageDraftRecord(),
    ))).resolves.toEqual({ ok: false, code });
    await expect(readInitialAggregateState()).resolves.toEqual({
      packages: 0,
      workflows: 0,
      drafts: 0,
      creationIntents: 0,
      usageRows: 1,
      unpublishedContentBytes: 0,
    });
  });

  it('keeps DLC creation independent from publisher usage quota rows', async () => {
    await database.exec(`
      delete from workshop_profile_usage where profile_id = '${profileId}';
    `);

    await expect(inTransaction((transaction) => createWorkshopPackageDraft(
      { ...actor, roles: ['admin'] },
      transaction,
      'dlc',
      {
        schemaVersion: 1,
        data: {
          clientRequestId: privateClientRequestId,
          displayName: 'Official',
          slug: 'official',
        },
      },
      generateAuthoringId,
    ))).resolves.toMatchObject({ packageId: 'dlc:daoyuan.official', revision: 0 });
    await expect(readInitialAggregateState()).resolves.toMatchObject({
      packages: 1,
      workflows: 1,
      drafts: 1,
      creationIntents: 1,
      usageRows: 0,
    });
  });

  it('stores the package ID the Workshop ID grammar composes from its local name', async () => {
    const dlcPackageRecordId = '01890d57-02d8-7cc1-98a1-123456789aff';
    const created = await withReplicaFixtureWrites(database, () => database.query<{
      type: string;
      package_id: string;
    }>(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id, created_by_profile_id
      ) values
        ($1, 'mod', 'snow_theme', $3, $4, $3),
        ($2, 'dlc', 'snow_theme', null, null, $3)
      returning type, package_id
    `, [packageRecordId, dlcPackageRecordId, profileId, publisherId], { rowMode: 'object' }));
    expect(created.rows).toEqual([
      { type: 'mod', package_id: workshopModPackageId(publisherId, 'snow_theme') },
      { type: 'dlc', package_id: workshopDlcPackageId('snow_theme') },
    ]);
  });

  it('updates quota only when payload bytes change while preserving revision CAS', async () => {
    await createInitialDraft();
    const loaded = await readDraft();
    const update = (
      expectedRevision: number,
      summary: string,
      queryLog?: QueryLogEntry[],
    ) => {
      const operation = (transaction: WorkshopDatabaseTransaction) => updateWorkshopDraftBasic(
        actor,
        transaction,
        {
          schemaVersion: 1,
          data: {
            draftId,
            expectedRevision,
            version: loaded.draft.version,
            displayName: loaded.draft.displayName,
            summary,
            tags: loaded.draft.tags,
          },
        },
      );
      return queryLog
        ? inLoggedTransaction(queryLog, operation)
        : inTransaction(operation);
    };

    const payloadChangeLog: QueryLogEntry[] = [];
    const first = await update(0, 'East', payloadChangeLog);
    expect(first).toMatchObject({ draftId, revision: 1, changed: true });
    expect(payloadChangeLog.some(({ query }) => (
      /update "workshop_unpublished_quota_allocations"/iu.test(query)
    ))).toBe(true);

    const readQuotaState = async () => {
      const state = await database.query<{
        content_bytes: bigint;
        allocation_updated_at: Date;
        unpublished_content_bytes: bigint;
        usage_updated_at: Date;
      }>(`
        select allocation.content_bytes,
          allocation.updated_at as allocation_updated_at,
          usage.unpublished_content_bytes,
          usage.updated_at as usage_updated_at
        from workshop_unpublished_quota_allocations allocation
        inner join workshop_profile_usage usage
          on usage.profile_id = allocation.content_owner_profile_id
        where allocation.package_record_id = $1
      `, [packageRecordId], { rowMode: 'object' });
      const row = state.rows[0];
      if (!row) throw new Error('Expected unpublished quota state');
      return row;
    };
    const afterPayloadChange = await readQuotaState();
    expect(Number(afterPayloadChange.content_bytes)).toBe(first.payloadBytes);
    expect(afterPayloadChange.unpublished_content_bytes).toBe(
      afterPayloadChange.content_bytes,
    );

    const samePayloadLog: QueryLogEntry[] = [];
    const second = await update(1, 'West', samePayloadLog);
    expect(second).toMatchObject({ draftId, revision: 2, changed: true });
    expect(second.payloadBytes).toBe(first.payloadBytes);
    expect(samePayloadLog.some(({ query }) => (
      /update "workshop_unpublished_quota_allocations"/iu.test(query)
    ))).toBe(false);
    await expect(readQuotaState()).resolves.toEqual(afterPayloadChange);

    await expect(update(1, 'West')).rejects.toMatchObject({
      code: 'DRAFT_REVISION_CONFLICT',
    } satisfies Partial<WorkshopAuthoringError>);

    await expect(update(1, 'Stale')).rejects.toMatchObject({
      code: 'DRAFT_REVISION_CONFLICT',
    } satisfies Partial<WorkshopAuthoringError>);
  });

  it('persists every section and style mutation through its declared slice footprint', async () => {
    await createInitialDraft();

    await inTransaction((transaction) => updateWorkshopDraftBasic(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        version: '1.1.0',
        displayName: 'Snowfall',
        summary: 'Winter theme',
        tags: ['visual'],
      },
    }));
    await inTransaction((transaction) => updateWorkshopDraftRelations(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 1,
        dependencies: { 'dlc:daoyuan.foundation': '^1.0.0' },
        conflicts: {},
      },
    }, { relationCatalog: { areAvailableTargets: async () => true } }));
    await inTransaction((transaction) => updateWorkshopDraftReadme(actor, transaction, {
      schemaVersion: 1,
      data: { draftId, expectedRevision: 2, readme: '# Snowfall\n' },
    }));
    await inTransaction((transaction) => createWorkshopDraftStyle(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 3,
        path: 'assets/theme.css',
        content: 'body { color: white; }',
      },
    }));
    await inTransaction((transaction) => createWorkshopDraftStyle(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 4,
        path: 'assets/accent.css',
        content: '.accent { color: blue; }',
      },
    }));
    await inTransaction((transaction) => reorderWorkshopDraftStyles(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 5,
        styleOrder: ['assets/accent.css', 'assets/theme.css'],
      },
    }));
    await inTransaction((transaction) => updateWorkshopDraftStyle(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 6,
        path: 'assets/theme.css',
        content: 'body { color: snow; }',
      },
    }));
    await inTransaction((transaction) => deleteWorkshopDraftStyle(actor, transaction, {
      schemaVersion: 1,
      data: { draftId, expectedRevision: 7, path: 'assets/accent.css' },
    }));

    await expect(readDraft()).resolves.toMatchObject({
      revision: 8,
      draft: {
        version: '1.1.0',
        displayName: 'Snowfall',
        summary: 'Winter theme',
        dependencies: { 'dlc:daoyuan.foundation': '^1.0.0' },
        conflicts: {},
        readme: '# Snowfall\n',
        styles: { 'assets/theme.css': 'body { color: snow; }' },
        ordering: { styleOrder: ['assets/theme.css'] },
      },
    });
  });

  it('persists every entry mutation through its declared slice footprint', async () => {
    await createInitialDraft();

    await inTransaction((transaction) => createWorkshopDraftEntry(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        type: 'worldbook',
        label: 'Lore',
      },
    }, sectionMutationOptions));
    await inTransaction((transaction) => createWorkshopDraftEntry(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 1,
        type: 'character',
        label: 'Hero',
      },
    }, sectionMutationOptions));
    await inTransaction((transaction) => reorderWorkshopDraftEntries(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 2,
        worldbookOrder: [otherEntryId, entryId],
        regexOrder: [],
      },
    }));

    const beforeUpdate = await readDraft();
    const lore = beforeUpdate.draft.entries[entryId];
    if (!lore || lore.type !== 'worldbook') throw new Error('Expected Worldbook entry');
    await inTransaction((transaction) => updateWorkshopDraftEntry(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 3,
        entryId,
        entry: {
          ...lore,
          content: {
            ...lore.content,
            displayName: 'Snow lore',
            worldbook: {
              ...lore.content.worldbook,
              comment: 'Snow lore',
              content: 'Snow remembers.',
            },
          },
        },
      },
    }));
    await inTransaction((transaction) => convertWorkshopDraftEntry(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 4,
        entryId,
        targetType: 'character',
      },
    }));
    await inTransaction((transaction) => deleteWorkshopDraftEntry(actor, transaction, {
      schemaVersion: 1,
      data: { draftId, expectedRevision: 5, entryId: otherEntryId },
    }));

    const beforeImport = await readDraft();
    const preview = parseTavernJsonImport(JSON.stringify({
      entries: {
        7: { uid: 7, comment: 'Imported lore ', content: 'Northern snow' },
      },
    }), {
      mode: 'append',
      existingEntries: Object.values(beforeImport.draft.entries).flatMap((entry): TavernJsonImportExistingEntry[] => {
        if (entry.type === 'regex') return [{ type: entry.type, localId: entry.localId }];
        return isWorkshopEntityEntry(entry) ? [{ type: entry.type, localId: entry.content.worldbook.id }] : [];
      }),
    });
    if (!preview.canImport) throw new Error('Expected valid Tavern import fixture');
    await inTransaction((transaction) => importWorkshopDraftEntries(actor, transaction, {
      schemaVersion: 2,
      data: {
        draftId,
        expectedRevision: 6,
        contentVersion: 2,
        mode: 'append',
        entries: [...preview.entries],
      },
    }, sectionMutationOptions));

    const importedEntryId = `entry_${assetGcOutboxId}`;
    await expect(readDraft()).resolves.toMatchObject({
      revision: 7,
      draft: {
        entries: {
          [entryId]: {
            type: 'character',
            content: { displayName: 'Snow lore', worldbook: { content: 'Snow remembers.' } },
          },
          [importedEntryId]: {
            type: 'worldbook',
            content: {
              displayName: 'Imported lore',
              worldbook: { id: 7, comment: 'Imported lore ' },
            },
          },
        },
        ordering: {
          worldbookOrder: [entryId, importedEntryId],
          regexOrder: [],
        },
      },
    });
  });

  it('rejects complete entry updates beyond the exact canonical section limit', async () => {
    await createInitialDraft();
    await inTransaction((transaction) => createWorkshopDraftEntry(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        type: 'character',
        label: 'Xiaoguang',
      },
    }, sectionMutationOptions));
    const withCharacter = await readDraft();
    const character = withCharacter.draft.entries[entryId];
    if (!character || character.type !== 'character') throw new Error('Expected Character');
    const emptyBytes = workshopAuthoringCanonicalDocumentByteLength(character);
    const exactCharacter = {
      ...character,
      content: {
        ...character.content,
        worldbook: {
          ...character.content.worldbook,
          content: 'x'.repeat(WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES - emptyBytes),
        },
      },
    };
    expect(workshopAuthoringCanonicalDocumentByteLength(exactCharacter)).toBe(
      WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES,
    );
    await expect(inTransaction((transaction) => updateWorkshopDraftEntry(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        entryId,
        expectedRevision: 1,
        entry: exactCharacter,
      },
    }))).resolves.toMatchObject({ revision: 2, changed: true });

    await expect(inTransaction((transaction) => updateWorkshopDraftEntry(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        entryId,
        expectedRevision: 2,
        entry: {
          ...exactCharacter,
          content: {
            ...exactCharacter.content,
            displayName: `${exactCharacter.content.displayName}x`,
          },
        },
      },
    }))).rejects.toMatchObject({ code: 'AUTHORING_SECTION_TOO_LARGE' });

    const afterRejectedGrowth = await readDraft();
    expect(afterRejectedGrowth.revision).toBe(2);
    expect(afterRejectedGrowth.draft.entries[entryId]).toEqual(exactCharacter);
    expect(workshopAuthoringCanonicalDocumentByteLength(
      afterRejectedGrowth.draft.entries[entryId],
    )).toBe(WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES);
  });

  it('attaches, renames, reorders and releases script resources without reading their content', async () => {
    await createInitialDraft();
    const first = await attachTestResourceEntry(0, testScriptResource('Round counter', 'export const rounds = 0;'), 'Round counter');
    const second = await attachTestResourceEntry(first.revision, testScriptResource('Status bar', 'export {}'), 'Status bar');
    expect(first.entryId).toBe(entryId);
    expect(second.entryId).toBe(otherEntryId);
    await expect(readEntryContentReference(first.source.privateObjectId))
      .resolves.toEqual({ reference_count: 1, state: 'active', draft_references: 1 });

    // Metadata and order saves touch only the references; no resource store is involved.
    await expect(inTransaction((transaction) => updateWorkshopDraftEntryMetadata(actor, transaction, {
      schemaVersion: 3,
      data: { draftId, entryId, expectedRevision: second.revision, name: 'Rounds', enabled: false },
    }, { scriptAuthoringEnabled: false }))).rejects.toMatchObject({ code: 'SCRIPT_AUTHORING_UNAVAILABLE' });
    await expect(inTransaction((transaction) => updateWorkshopDraftEntryMetadata(actor, transaction, {
      schemaVersion: 3,
      data: { draftId, entryId, expectedRevision: second.revision, name: 'Rounds', enabled: false },
    }, { scriptAuthoringEnabled: true }))).resolves.toMatchObject({ revision: second.revision + 1, changed: true });
    await expect(inTransaction((transaction) => updateWorkshopDraftEntry(actor, transaction, {
      schemaVersion: 2,
      data: {
        draftId, entryId, expectedRevision: second.revision + 1, contentVersion: 2,
        entry: testScriptResource('Rounds', 'export const rounds = 1;'),
      },
    }))).rejects.toMatchObject({ code: 'ENTRY_CONTENT_RESOURCE_REQUIRED' });
    await inTransaction((transaction) => reorderWorkshopDraftEntries(actor, transaction, {
      schemaVersion: 3,
      data: {
        draftId,
        expectedRevision: second.revision + 1,
        contentVersion: dymodTestContentVersion,
        worldbookOrder: [],
        regexOrder: [],
        scriptOrder: [otherEntryId, entryId],
      },
    }));

    const revision = second.revision + 2;
    const list = await inTransaction((transaction) => readAuthoringEntryList(transaction, actor, draftId));
    expect(list).toEqual({
      draftId,
      revision,
      contentVersion: dymodTestContentVersion,
      entries: [
        { entryId: otherEntryId, type: 'script', label: 'Status bar', order: 0, localId: null },
        { entryId, type: 'script', label: 'Rounds', order: 1, localId: null },
      ],
    });
    await expect(inTransaction((transaction) => readAuthoringEntry(transaction, actor, { draftId, entryId })))
      .resolves.toMatchObject({
        revision,
        entry: { type: 'script', name: 'Rounds', enabled: false, source: { blobId: first.source.blobId } },
      });

    // Removing the last reference hands the object to the existing GC lifecycle.
    await inTransaction((transaction) => deleteWorkshopDraftEntry(actor, transaction, {
      schemaVersion: 1,
      data: { draftId, expectedRevision: revision, entryId },
    }));
    await expect(readEntryContentReference(first.source.privateObjectId))
      .resolves.toEqual({ reference_count: 0, state: 'pending_delete', draft_references: 0 });
    await expect(database.query(
      `select count(*)::int as count from workshop_cleanup_outbox where topic = 'asset_gc' and aggregate_id = $1`,
      [first.source.privateObjectId],
      { rowMode: 'object' },
    )).resolves.toMatchObject({ rows: [{ count: 1 }] });
    await expect(readEntryContentReference(second.source.privateObjectId))
      .resolves.toEqual({ reference_count: 1, state: 'active', draft_references: 1 });
  });

  it('rejects oversized full saves and asset rewrites without changing the Draft', async () => {
    await createInitialDraft();
    const readme = exactUtf8Text(
      '![Legacy](assets/legacy.webp)\n\n',
      WORKSHOP_AUTHORING_README_SOURCE_MAX_BYTES,
    );
    const stylePath = 'assets/theme.css';
    const style = `${exactUtf8Text(
      '.hero { background: url("./legacy.webp") }\n/*',
      WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES - 2,
    )}*/`;
    const renamedPath = 'assets/archive_with_a_much_longer_name.webp';
    expect(workshopAuthoringTextByteLength(readme)).toBe(
      WORKSHOP_AUTHORING_README_SOURCE_MAX_BYTES,
    );
    expect(workshopAuthoringTextByteLength(style)).toBe(
      WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES,
    );
    await expect(inTransaction((transaction) => applyDraftUpdate(
      transaction,
      { actor, draftId, expectedRevision: 0 },
      ({ lockedDraft }) => ({
        draft: {
          ...lockedDraft.draft,
          readme,
          styles: { [stylePath]: style },
          ordering: { ...lockedDraft.draft.ordering, styleOrder: [stylePath] },
          assets: { [inheritedAssetId]: createInheritedDraftAsset() },
        },
        changedSlices: [
          { kind: 'readme', itemKey: '' },
          { kind: 'style', itemKey: stylePath },
          { kind: 'ordering', itemKey: '' },
          { kind: 'assets', itemKey: '' },
        ],
        identityDelta: {
          createdEntryIds: [],
          deletedEntryIds: [],
          createdAssetIds: [inheritedAssetId],
          deletedAssetIds: [],
        },
        result: undefined,
      }),
    ))).resolves.toMatchObject({
      ok: true,
      value: { savedDraft: { revision: 1, changed: true } },
    });

    await expect(inTransaction((transaction) => updateWorkshopDraftReadme(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 1,
        readme: `${readme}x`,
      },
    }))).rejects.toMatchObject({ code: 'AUTHORING_SECTION_TOO_LARGE' });
    const rename = (expectedRevision: number) => mutateWorkshopDraftAsset(
      requestIdentity(),
      new Request('https://daoyuan.example/workshop/api/authoring'),
      {
        schemaVersion: 1,
        data: { draftId, assetId: inheritedAssetId, expectedRevision, path: renamedPath },
      },
      renamedPath,
      renameWorkshopDraftAsset,
    );
    await expect(rename(1)).rejects.toMatchObject({
      code: 'AUTHORING_SECTION_TOO_LARGE',
    });
    await expect(inTransaction((transaction) => updateWorkshopDraftReadme(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 1,
        readme: null,
      },
    }))).resolves.toMatchObject({ revision: 2, changed: true });
    await expect(rename(2)).rejects.toMatchObject({
      code: 'AUTHORING_SECTION_TOO_LARGE',
    });

    await expect(readDraft()).resolves.toMatchObject({
      revision: 2,
      draft: {
        readme: null,
        styles: { [stylePath]: style },
        assets: { [inheritedAssetId]: { path: 'assets/legacy.webp' } },
      },
    });
  });

  it('does not evaluate a trusted mutation for a stale revision', async () => {
    await createInitialDraft();
    const loaded = await readDraft();
    await inTransaction((transaction) => updateWorkshopDraftBasic(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        version: loaded.draft.version,
        displayName: loaded.draft.displayName,
        summary: 'Advance the revision',
        tags: loaded.draft.tags,
      },
    }));

    let reducerCalls = 0;
    await expect(mutateDraft({
      actor,
      draftId,
      expectedRevision: 0,
      reduce(currentDraft) {
        reducerCalls += 1;
        return {
          draft: currentDraft,
          changedSlices: [],
          identityDelta: { createdEntryIds: [], deletedEntryIds: [], createdAssetIds: [], deletedAssetIds: [] },
          result: undefined,
        };
      },
    })).resolves.toEqual({
      ok: false,
      code: 'DRAFT_REVISION_CONFLICT',
      // Both compared revisions stay with the rejection.
      check: { reason: 'revision_stale', expected: { revision: 0 }, observed: { revision: 1 } },
    });
    expect(reducerCalls).toBe(0);
  });

  it('marks a corrupt Draft materialization with its failed write stage', async () => {
    await createInitialDraft();
    const loaded = await readDraft();
    await inTransaction((transaction) => updateWorkshopDraftBasic(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        version: loaded.draft.version,
        displayName: loaded.draft.displayName,
        summary: 'Write a basic slice',
        tags: loaded.draft.tags,
      },
    }));
    await withReplicaFixtureWrites(database, () => database.query(`
      update workshop_authoring_draft_slices set value_hash = $1 where draft_id = $2 and kind = 'basic'
    `, ['f'.repeat(64), draftId]));

    const result = await mutateDraft({
      actor,
      draftId,
      expectedRevision: 1,
      reduce: () => { throw new Error('A corrupt Draft must not reach its reducer'); },
    });

    expect(result).toMatchObject({ ok: false, code: 'DRAFT_DATA_INVALID' });
    // The materialization cause names its stage instead of the outer persistence phase.
    expect(readFailurePhase(result.ok ? undefined : result.cause)).toMatchObject({
      phase: 'draft_materialize',
    });
  });

  it('creates and deletes entry content with atomic identity, quota and revision updates', async () => {
    await createInitialDraft();
    const readQuotaState = () => database.query<{
      payload_bytes: bigint;
      unpublished_content_bytes: bigint;
    }>(`
      select draft.payload_bytes, usage.unpublished_content_bytes
      from workshop_authoring_drafts draft
      cross join workshop_profile_usage usage
      where draft.draft_id = $1 and usage.profile_id = $2
    `, [draftId, profileId], { rowMode: 'object' }).then(({ rows }) => rows[0]!);
    const initial = await readQuotaState();

    const created = await inTransaction((transaction) => createWorkshopDraftEntry(
      actor, transaction,
      {
        schemaVersion: 1,
        data: { draftId, expectedRevision: 0, type: 'worldbook', label: 'Snow' },
      },
      sectionMutationOptions,
    ));
    expect(created).toMatchObject({ draftId, revision: 1, changed: true, entryId });
    const afterCreate = await readQuotaState();
    expect(afterCreate.unpublished_content_bytes).toBe(afterCreate.payload_bytes);
    expect(afterCreate.unpublished_content_bytes).toBeGreaterThan(initial.unpublished_content_bytes);
    await expect(database.query(
      'select entry_id from workshop_package_entry_identities where entry_id = $1',
      [entryId.slice('entry_'.length)],
    )).resolves.toEqual(expect.objectContaining({ rows: [{ entry_id: entryId.slice('entry_'.length) }] }));

    const deleted = await inTransaction((transaction) => deleteWorkshopDraftEntry(
      actor, transaction,
      { schemaVersion: 1, data: { draftId, expectedRevision: 1, entryId } },
    ));
    expect(deleted).toMatchObject({ draftId, revision: 2, changed: true });
    await expect(readQuotaState()).resolves.toEqual(initial);
    const current = await readDraft();
    expect(current.revision).toBe(2);
    expect(current.draft.entries).toEqual({});
    expect(current.draft.ordering.regexOrder).toEqual([]);
    await expect(database.query(
      'select entry_id from workshop_package_entry_identities where entry_id = $1',
      [entryId.slice('entry_'.length)],
    )).resolves.toEqual(expect.objectContaining({ rows: [{ entry_id: entryId.slice('entry_'.length) }] }));
  });

  it('bulk deletes entries with one revision while preserving shared assets and identity ledgers', async () => {
    await createDraftWithSharedAsset();
    const before = await readBulkDeletionState();
    const regexEntryId = `entry_${assetGcOutboxId}`;

    const saved = await inTransaction((transaction) => deleteWorkshopDraftEntries(
      actor,
      transaction,
      {
        schemaVersion: 1,
        data: {
          draftId,
          expectedRevision: before.draft.revision,
          entryIds: [entryId, regexEntryId],
        },
      },
    ));

    const after = await readBulkDeletionState();
    expect(saved).toMatchObject({
      draftId, revision: before.draft.revision + 1, changed: true,
    });
    expect(after.draft.revision).toBe(saved.revision);
    expect(after.draft.draft).toEqual({
      ...before.draft.draft,
      entries: { [otherEntryId]: before.draft.draft.entries[otherEntryId] },
      ordering: {
        ...before.draft.draft.ordering,
        worldbookOrder: [otherEntryId],
        regexOrder: [],
      },
    });
    expect(after.entryIdentities).toEqual(before.entryIdentities);
    expect(after.assetIdentities).toEqual(before.assetIdentities);
    expect(after.privateAsset).toEqual({
      ...before.privateAsset,
      revision: saved.revision,
      contentHash: encodeAuthoringDraftForStorage(after.draft.draft).contentHash,
    });
    expect(after.contentBytes).toBe(saved.payloadBytes);
    expect(after.contentBytes).toBeLessThan(before.contentBytes);
    await expect(database.query(
      `select item_key, value_envelope from workshop_authoring_draft_slices
       where draft_id = $1 and kind = 'entry' and item_key = any($2::text[])
       order by item_key`,
      [draftId, [entryId, regexEntryId]],
    )).resolves.toMatchObject({
      rows: [entryId, regexEntryId].sort().map((itemKey) => ({
        item_key: itemKey,
        value_envelope: { schemaVersion: 4, data: { present: false } },
      })),
    });
  });

  it.each([
    ['missing entry', 'ENTRY_NOT_FOUND'],
    ['stale revision', 'DRAFT_REVISION_CONFLICT'],
    ['another owner', 'DRAFT_NOT_FOUND'],
    ['frozen draft', 'DRAFT_NOT_EDITABLE'],
  ])('rejects bulk deletion for %s without changing persisted state', async (scenario, code) => {
    await createDraftWithSharedAsset();
    if (scenario === 'frozen draft') {
      await database.query(
        'update workshop_authoring_drafts set frozen_at = now() where draft_id = $1',
        [draftId],
      );
    }
    const before = await readBulkDeletionState();
    const selectedIds = [
      entryId,
      scenario === 'missing entry'
        ? 'entry_01890d57-02d8-7cc1-98a1-123456789fff'
        : otherEntryId,
    ];

    await expect(inTransaction((transaction) => deleteWorkshopDraftEntries(
      scenario === 'another owner' ? otherActor : actor,
      transaction,
      {
        schemaVersion: 1,
        data: {
          draftId,
          expectedRevision: before.draft.revision - (scenario === 'stale revision' ? 1 : 0),
          entryIds: selectedIds,
        },
      },
    ))).rejects.toMatchObject({ code });
    await expect(readBulkDeletionState()).resolves.toEqual(before);
  });

  it('applies async asset proposals with exact identity deltas and retains the ledger', async () => {
    await createInitialDraft();
    let proposalSawLockedContext = false;
    const created = await inTransaction((transaction) => applyDraftUpdate(
      transaction,
      { actor, draftId, expectedRevision: 0 },
      async ({ transaction: proposalTransaction, lockedDraft }) => {
        proposalSawLockedContext = proposalTransaction === transaction
          && lockedDraft.packageRecordId === packageRecordId
          && lockedDraft.revision === 0;
        await Promise.resolve();
        return {
          draft: {
            ...lockedDraft.draft,
            assets: {
              ...lockedDraft.draft.assets,
              [assetId]: createDraftAsset(),
            },
          },
          changedSlices: [{ kind: 'assets', itemKey: '' }],
          identityDelta: {
            createdEntryIds: [],
            deletedEntryIds: [],
            createdAssetIds: [assetId],
            deletedAssetIds: [],
          },
          result: { assetId },
        };
      },
    ));
    expect(proposalSawLockedContext).toBe(true);
    expect(created).toMatchObject({
      ok: true,
      value: {
        savedDraft: { revision: 1, changed: true },
        result: { assetId },
      },
    });
    await expect(database.query(
      'select asset_id from workshop_package_asset_identities where asset_id = $1',
      [assetId.slice('asset_'.length)],
    )).resolves.toMatchObject({ rows: [{ asset_id: assetId.slice('asset_'.length) }] });

    await expect(inTransaction((transaction) => applyDraftUpdate(
      transaction,
      { actor, draftId, expectedRevision: 1 },
      ({ lockedDraft }) => ({
        draft: { ...lockedDraft.draft, assets: {} },
        changedSlices: [{ kind: 'assets', itemKey: '' }],
        identityDelta: {
          createdEntryIds: [],
          deletedEntryIds: [],
          createdAssetIds: [],
          deletedAssetIds: [assetId],
        },
        result: undefined,
      }),
    ))).resolves.toMatchObject({
      ok: true,
      value: { savedDraft: { revision: 2, changed: true } },
    });
    await expect(readDraft()).resolves.toMatchObject({ revision: 2, draft: { assets: {} } });
    await expect(database.query(
      'select asset_id from workshop_package_asset_identities where asset_id = $1',
      [assetId.slice('asset_'.length)],
    )).resolves.toMatchObject({ rows: [{ asset_id: assetId.slice('asset_'.length) }] });
  });

  it('renames and deletes a private asset with CAS, lock order and trigger-ledger integrity', async () => {
    await createInitialDraft();
    await inTransaction((transaction) => createWorkshopDraftEntry(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        type: 'character',
        label: 'Xiaoguang',
      },
    }, sectionMutationOptions));
    const withCharacter = await readDraft();
    const character = withCharacter.draft.entries[entryId];
    if (!character || character.type !== 'character') throw new Error('Expected Character');
    await expect(inTransaction((transaction) => applyDraftUpdate(
      transaction,
      { actor, draftId, expectedRevision: 1 },
      ({ lockedDraft }) => ({
        draft: {
          ...lockedDraft.draft,
          readme: '![Snow](assets/snow.webp)\n',
          styles: { 'assets/theme.css': '.hero { background: url("./snow.webp") }\n' },
          ordering: {
            ...lockedDraft.draft.ordering,
            styleOrder: ['assets/theme.css'],
          },
          assets: { ...lockedDraft.draft.assets, [assetId]: createDraftAsset() },
          entries: {
            ...lockedDraft.draft.entries,
            [entryId]: {
              ...character,
              content: {
                ...character.content,
                worldbook: {
                  ...character.content.worldbook,
                  content: '![Entry](assets/snow.webp)',
                },
                images: [{
                  assetId,
                  theme: 'winter',
                  tags: ['snow'],
                  comment: 'Winter',
                }],
              },
            },
          },
        },
        changedSlices: [
          { kind: 'readme', itemKey: '' },
          { kind: 'style', itemKey: 'assets/theme.css' },
          { kind: 'ordering', itemKey: '' },
          { kind: 'assets', itemKey: '' },
          { kind: 'entry', itemKey: entryId },
        ],
        identityDelta: {
          createdEntryIds: [],
          deletedEntryIds: [],
          createdAssetIds: [assetId],
          deletedAssetIds: [],
        },
        result: undefined,
      }),
    ))).resolves.toMatchObject({
      ok: true,
      value: { savedDraft: { revision: 2, changed: true } },
    });
    await seedActivePrivateAssetReference();

    const renamedEntryContents = {
      [entryId]: '![Entry](assets/winter.webp)\n',
    };
    const queryLog: QueryLogEntry[] = [];
    await expect(mutateAsset({
      actor,
      draftId,
      assetId,
      expectedRevision: 2,
      references: {
        sourcePath: 'assets/snow.webp',
        entryContents: renamedEntryContents,
        readme: '![Snow](assets/winter.webp)\n',
        styles: { 'assets/theme.css': '.hero { background: url("./winter.webp") }\n' },
      },
      operation: { kind: 'rename', path: 'assets/winter.webp' },
    }, queryLog)).resolves.toMatchObject({
      ok: true,
      value: {
        draftId,
        revision: 3,
        changed: true,
        assetId,
        path: 'assets/winter.webp',
      },
    });

    const preliminaryReferenceIndex = queryLog.findIndex(({ query }) => (
      /from "workshop_draft_private_image_references"/iu.test(query)
      && !/for update/iu.test(query)
    ));
    const packageLockIndex = queryLog.findIndex(({ query }) => (
      /from "workshop_packages"/iu.test(query) && /for update/iu.test(query)
    ));
    const usageLockIndex = queryLog.findIndex(({ query }) => (
      /from "workshop_profile_usage"/iu.test(query)
      && /order by "workshop_profile_usage"\."profile_id" asc/iu.test(query)
      && /for update/iu.test(query)
    ));
    const workflowLockIndex = queryLog.findIndex(({ query }) => (
      /from "workshop_package_version_workflows"/iu.test(query) && /for update/iu.test(query)
    ));
    const draftLockIndex = queryLog.findIndex(({ query }) => (
      /from "workshop_authoring_drafts"/iu.test(query) && /for update/iu.test(query)
    ));
    const objectLockIndex = queryLog.findIndex(({ query }) => (
      /from "workshop_private_image_objects"/iu.test(query) && /for update/iu.test(query)
    ));
    const referenceLockIndex = queryLog.findIndex(({ query }) => (
      /from "workshop_draft_private_image_references"/iu.test(query)
      && /for update/iu.test(query)
    ));
    expect(preliminaryReferenceIndex).toBeGreaterThanOrEqual(0);
    expect(packageLockIndex).toBeGreaterThan(preliminaryReferenceIndex);
    expect(usageLockIndex).toBeGreaterThan(packageLockIndex);
    expect(workflowLockIndex).toBeGreaterThan(usageLockIndex);
    expect(draftLockIndex).toBeGreaterThan(workflowLockIndex);
    expect(objectLockIndex).toBeGreaterThan(draftLockIndex);
    expect(referenceLockIndex).toBeGreaterThan(objectLockIndex);

    await expect(readDraft()).resolves.toMatchObject({
      revision: 3,
      draft: {
        readme: '![Snow](assets/winter.webp)\n',
        entries: {
          [entryId]: {
            content: {
              worldbook: { content: '![Entry](assets/winter.webp)\n' },
            },
          },
        },
        assets: {
          [assetId]: {
            path: 'assets/winter.webp',
            blobId: assetBlobId,
            source: { kind: 'draft_private', privateObjectId, blobId: assetBlobId },
          },
        },
      },
    });
    const beforeStaleDelete = await readPrivateAssetState();
    await expect(mutateAsset({
      actor,
      draftId,
      assetId,
      expectedRevision: 2,
      references: {
        sourcePath: 'assets/winter.webp',
        entryContents: renamedEntryContents,
        readme: '![Snow]()\n',
        styles: { 'assets/theme.css': '.hero { background: url("") }\n' },
      },
      operation: { kind: 'delete' },
    })).resolves.toEqual({
      ok: false,
      code: 'DRAFT_REVISION_CONFLICT',
      check: { reason: 'revision_stale', expected: { revision: 2 }, observed: { revision: 3 } },
    });
    await expect(readPrivateAssetState()).resolves.toEqual(beforeStaleDelete);

    const deleteReferences = {
        sourcePath: 'assets/winter.webp',
        entryContents: { [entryId]: '![Entry]()\n' },
        readme: '![Snow]()\n',
        styles: { 'assets/theme.css': '.hero { background: url("") }\n' },
    };
    await expect(inTransaction((transaction) => deleteWorkshopDraftAsset(
      actor,
      transaction,
      {
        schemaVersion: 1,
        data: { draftId, assetId, expectedRevision: 3 },
      },
      deleteReferences,
      () => assetGcOutboxId,
    ))).resolves.toMatchObject({
      response: { draftId, revision: 4, changed: true, assetId },
      cleanupOutboxIds: [assetGcOutboxId],
    });

    const deletedDraft = await readDraft();
    expect(deletedDraft).toMatchObject({
      revision: 4,
      draft: {
        readme: '![Snow]()\n',
        assets: {},
        entries: {
          [entryId]: {
            type: 'character',
            content: {
              worldbook: { content: '![Entry]()\n' },
              images: [{
                assetId: null,
                theme: 'winter',
                tags: ['snow'],
                comment: 'Winter',
              }],
            },
          },
        },
      },
    });
    const deletedPrivateAsset = await readPrivateAssetState();
    expect(deletedPrivateAsset).toMatchObject({
      revision: 4,
      unpublishedPrivateBlobBytes: 4096,
      referenceCount: 0,
      unreferencedAt: expect.any(Date),
      quotaReleasedAt: null,
      referenceRows: 0,
    });
    await expect(database.query<{
      outbox_id: string;
      aggregate_id: string;
      available_at: Date;
    }>(`
      select outbox_id, aggregate_id, available_at
      from workshop_cleanup_outbox
      where outbox_id = $1 and topic = 'asset_gc'
    `, [assetGcOutboxId], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [{
        outbox_id: assetGcOutboxId,
        aggregate_id: privateObjectId,
        available_at: deletedPrivateAsset.unreferencedAt,
      }],
    });
    await expect(database.query(
      'select asset_id from workshop_package_asset_identities where asset_id = $1',
      [assetId.slice('asset_'.length)],
    )).resolves.toMatchObject({ rows: [{ asset_id: assetId.slice('asset_'.length) }] });
  });

  it('requires the cover mutation and releases its private image reference', async () => {
    await createInitialDraft();
    await expect(inTransaction((transaction) => applyDraftUpdate(
      transaction,
      { actor, draftId, expectedRevision: 0 },
      ({ lockedDraft }) => ({
        draft: {
          ...lockedDraft.draft,
          assets: {
            ...lockedDraft.draft.assets,
            [assetId]: {
              ...createDraftAsset(),
              path: WORKSHOP_DYMOD_COVER_ASSET_PATH,
            },
          },
        },
        changedSlices: [{ kind: 'assets', itemKey: '' }],
        identityDelta: {
          createdEntryIds: [],
          deletedEntryIds: [],
          createdAssetIds: [assetId],
          deletedAssetIds: [],
        },
        result: undefined,
      }),
    ))).resolves.toMatchObject({
      ok: true,
      value: { savedDraft: { revision: 1, changed: true } },
    });
    await seedActivePrivateAssetReference();

    const references = {
      sourcePath: WORKSHOP_DYMOD_COVER_ASSET_PATH,
      entryContents: {},
      readme: '',
      styles: {},
    };
    await expect(inTransaction((transaction) => deleteWorkshopDraftAsset(
      actor,
      transaction,
      {
        schemaVersion: 1,
        data: { draftId, assetId, expectedRevision: 1 },
      },
      references,
      () => assetGcOutboxId,
    ))).rejects.toMatchObject({ code: 'ASSET_PATH_CONFLICT' });
    await expect(readDraft()).resolves.toMatchObject({
      revision: 1,
      draft: { assets: { [assetId]: { path: WORKSHOP_DYMOD_COVER_ASSET_PATH } } },
    });

    await expect(inTransaction((transaction) => deleteWorkshopDraftCover(
      actor,
      transaction,
      {
        schemaVersion: 1,
        data: { draftId, assetId, expectedRevision: 1 },
      },
      references,
      () => assetGcOutboxId,
    ))).resolves.toMatchObject({
      response: { draftId, assetId, revision: 2, changed: true },
      cleanupOutboxIds: [assetGcOutboxId],
    });
    await expect(readDraft()).resolves.toMatchObject({ revision: 2, draft: { assets: {} } });
    await expect(readPrivateAssetState()).resolves.toMatchObject({
      revision: 2,
      unpublishedPrivateBlobBytes: 4096,
      referenceCount: 0,
      quotaReleasedAt: null,
      referenceRows: 0,
    });
  });

  it('mutates inherited assets without requiring a private reference row', async () => {
    await createInitialDraft();
    await expect(inTransaction((transaction) => applyDraftUpdate(
      transaction,
      { actor, draftId, expectedRevision: 0 },
      ({ lockedDraft }) => ({
        draft: {
          ...lockedDraft.draft,
          readme: '![Legacy](assets/legacy.webp)\n',
          assets: {
            ...lockedDraft.draft.assets,
            [inheritedAssetId]: createInheritedDraftAsset(),
          },
        },
        changedSlices: [
          { kind: 'readme', itemKey: '' },
          { kind: 'assets', itemKey: '' },
        ],
        identityDelta: {
          createdEntryIds: [],
          deletedEntryIds: [],
          createdAssetIds: [inheritedAssetId],
          deletedAssetIds: [],
        },
        result: undefined,
      }),
    ))).resolves.toMatchObject({
      ok: true,
      value: { savedDraft: { revision: 1, changed: true } },
    });

    await expect(mutateAsset({
      actor,
      draftId,
      assetId: inheritedAssetId,
      expectedRevision: 1,
      references: {
        sourcePath: 'assets/legacy.webp',
        entryContents: {},
        readme: '![Legacy](assets/archive.webp)\n',
        styles: {},
      },
      operation: { kind: 'rename', path: 'assets/archive.webp' },
    })).resolves.toMatchObject({
      ok: true,
      value: { revision: 2, assetId: inheritedAssetId, path: 'assets/archive.webp' },
    });
    await expect(database.query(
      'select 1 from workshop_draft_private_image_references where draft_id = $1',
      [draftId],
    )).resolves.toMatchObject({ rows: [] });
    await expect(readDraft()).resolves.toMatchObject({
      revision: 2,
      draft: {
        assets: {
          [inheritedAssetId]: {
            path: 'assets/archive.webp',
            source: {
              kind: 'inherited_release',
              releaseId: inheritedReleaseId,
              assetId: inheritedAssetId,
              blobId: assetBlobId,
            },
          },
        },
      },
    });

    await expect(mutateAsset({
      actor,
      draftId,
      assetId: inheritedAssetId,
      expectedRevision: 2,
      references: {
        sourcePath: 'assets/archive.webp',
        entryContents: {},
        readme: '![Legacy]()\n',
        styles: {},
      },
      operation: { kind: 'delete' },
    })).resolves.toMatchObject({
      ok: true,
      value: { revision: 3, assetId: inheritedAssetId },
    });
    await expect(readDraft()).resolves.toMatchObject({
      revision: 3,
      draft: { readme: '![Legacy]()\n', assets: {} },
    });
  });

  it('rolls back when an asset proposal omits its exact identity delta', async () => {
    await createInitialDraft();
    await expect(inTransaction((transaction) => applyDraftUpdate(
      transaction,
      { actor, draftId, expectedRevision: 0 },
      ({ lockedDraft }) => ({
        draft: {
          ...lockedDraft.draft,
          assets: { [assetId]: createDraftAsset() },
        },
        changedSlices: [{ kind: 'assets', itemKey: '' }],
        identityDelta: { createdEntryIds: [], deletedEntryIds: [], createdAssetIds: [], deletedAssetIds: [] },
        result: undefined,
      }),
    ))).rejects.toThrow('asset identity delta does not match');
    await expect(readDraft()).resolves.toMatchObject({ revision: 0, draft: { assets: {} } });
    await expect(database.query(
      'select asset_id from workshop_package_asset_identities',
    )).resolves.toMatchObject({ rows: [] });
  });

  it('runs afterWrite only after a successful CAS and rolls back when the hook fails', async () => {
    await createInitialDraft();
    let noOpHookCalls = 0;
    await expect(inTransaction((transaction) => applyDraftUpdate(
      transaction,
      { actor, draftId, expectedRevision: 0 },
      ({ lockedDraft }) => ({
        draft: lockedDraft.draft,
        changedSlices: [],
        identityDelta: { createdEntryIds: [], deletedEntryIds: [], createdAssetIds: [], deletedAssetIds: [] },
        result: undefined,
        afterWrite() {
          noOpHookCalls += 1;
        },
      }),
    ))).resolves.toMatchObject({
      ok: true,
      value: { savedDraft: { revision: 0, changed: false } },
    });
    expect(noOpHookCalls).toBe(0);

    let hookSawSuccessfulCas = false;
    await expect(inTransaction((transaction) => applyDraftUpdate(
      transaction,
      { actor, draftId, expectedRevision: 0 },
      ({ lockedDraft }) => ({
        draft: {
          ...lockedDraft.draft,
          summary: 'Must roll back',
          assets: { [assetId]: createDraftAsset() },
        },
        changedSlices: [
          { kind: 'basic', itemKey: '' },
          { kind: 'assets', itemKey: '' },
        ],
        identityDelta: {
          createdEntryIds: [],
          deletedEntryIds: [],
          createdAssetIds: [assetId],
          deletedAssetIds: [],
        },
        result: undefined,
        afterWrite({ savedDraft }) {
          hookSawSuccessfulCas = savedDraft.revision === 1 && savedDraft.changed;
          throw new Error('afterWrite failed');
        },
      }),
    ))).rejects.toThrow('afterWrite failed');
    expect(hookSawSuccessfulCas).toBe(true);
    await expect(readDraft()).resolves.toMatchObject({
      revision: 0,
      draft: { summary: '', assets: {} },
    });
    await expect(database.query(
      'select asset_id from workshop_package_asset_identities',
    )).resolves.toMatchObject({ rows: [] });
  });

  it('rolls back when a trusted mutation omits its entry identity delta', async () => {
    await createInitialDraft();
    await expect(mutateDraft({
      actor,
      draftId,
      expectedRevision: 0,
      reduce(currentDraft) {
        return {
          draft: {
            ...currentDraft,
            ...createDraftEntry(currentDraft, { type: 'worldbook', label: 'Snow' }, {
              entryId: () => entryId,
              regexId: () => '550e8400-e29b-41d4-a716-446655440000',
            }).draft,
          },
          changedSlices: [
            { kind: 'entry', itemKey: entryId },
            { kind: 'ordering', itemKey: '' },
          ],
          identityDelta: { createdEntryIds: [], deletedEntryIds: [], createdAssetIds: [], deletedAssetIds: [] },
          result: undefined,
        };
      },
    })).rejects.toThrow('entry identity delta does not match');
    await expect(readDraft()).resolves.toMatchObject({ revision: 0, draft: { entries: {} } });
    await expect(database.query(
      'select entry_id from workshop_package_entry_identities',
    )).resolves.toMatchObject({ rows: [] });
  });

  it('converts Worldbook and Character entries through the dedicated mutation', async () => {
    await createInitialDraft();
    await inTransaction((transaction) => createWorkshopDraftEntry(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        type: 'worldbook',
        label: 'Lore',
      },
    }, sectionMutationOptions));
    await expect(inTransaction((transaction) => convertWorkshopDraftEntry(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 1,
        entryId,
        targetType: 'character',
      },
    }))).resolves.toMatchObject({ revision: 2, changed: true });
    await expect(readDraft()).resolves.toMatchObject({
      revision: 2,
      draft: {
        entries: {
          [entryId]: {
            type: 'character',
            content: { displayName: 'Lore', images: [], worldbook: { id: 0 } },
          },
        },
      },
    });

    await expect(inTransaction((transaction) => convertWorkshopDraftEntry(actor, transaction, {
      schemaVersion: 1,
      data: { draftId, expectedRevision: 2, entryId, targetType: 'worldbook' },
    }))).resolves.toMatchObject({ revision: 3, changed: true });
    await expect(database.query(
      'select entry_id from workshop_package_entry_identities where entry_id = $1',
      [entryId.slice('entry_'.length)],
    )).resolves.toMatchObject({ rows: [{ entry_id: entryId.slice('entry_'.length) }] });
  });

  it('does not disclose or mutate another publisher\'s Draft', async () => {
    await createInitialDraft();
    const source = await readDraft();
    expect(canReadCurrentDraft(otherActor, source)).toBe(false);

    await expect(inTransaction((transaction) => updateWorkshopDraftBasic(otherActor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        version: '1.0.0',
        displayName: 'Snow',
        summary: 'Forbidden',
        tags: [],
      },
    }))).rejects.toMatchObject({ code: 'DRAFT_NOT_FOUND' });

    let reducerCalls = 0;
    await expect(mutateDraft({
      actor: otherActor,
      draftId,
      expectedRevision: 0,
      reduce(currentDraft) {
        reducerCalls += 1;
        return {
          draft: currentDraft,
          changedSlices: [],
          identityDelta: { createdEntryIds: [], deletedEntryIds: [], createdAssetIds: [], deletedAssetIds: [] },
          result: undefined,
        };
      },
    })).resolves.toEqual({ ok: false, code: 'DRAFT_NOT_FOUND' });
    expect(reducerCalls).toBe(0);
  });

  it('does not run a direct Draft proposal for a banned owner', async () => {
    await createInitialDraft();
    let proposalCalls = 0;
    await expect(inTransaction((transaction) => applyDraftUpdate(
      transaction,
      { actor: { ...actor, status: 'banned' }, draftId, expectedRevision: 0 },
      ({ lockedDraft }) => {
        proposalCalls += 1;
        return {
          draft: { ...lockedDraft.draft, summary: 'Forbidden' },
          changedSlices: [{ kind: 'basic', itemKey: '' }],
          identityDelta: { createdEntryIds: [], deletedEntryIds: [], createdAssetIds: [], deletedAssetIds: [] },
          result: undefined,
        };
      },
    ))).resolves.toEqual({ ok: false, code: 'DRAFT_NOT_FOUND' });
    expect(proposalCalls).toBe(0);
    await expect(readDraft()).resolves.toMatchObject({
      revision: 0,
      draft: { summary: '' },
    });
  });

  it('rolls back an over-quota mutation without advancing revision', async () => {
    await createInitialDraft();
    const styles = Object.fromEntries(Array.from({ length: 17 }, (_, index) => [
      `assets/quota_${index}.css`,
      'x'.repeat(WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES),
    ]));
    await expect(inTransaction((transaction) => applyDraftUpdate(
      transaction,
      { actor, draftId, expectedRevision: 0 },
      ({ lockedDraft }) => ({
        draft: {
          ...lockedDraft.draft,
          styles,
          ordering: { ...lockedDraft.draft.ordering, styleOrder: Object.keys(styles) },
        },
        changedSlices: [
          ...Object.keys(styles).map((itemKey) => ({ kind: 'style' as const, itemKey })),
          { kind: 'ordering', itemKey: '' },
        ],
        identityDelta: {
          createdEntryIds: [],
          deletedEntryIds: [],
          createdAssetIds: [],
          deletedAssetIds: [],
        },
        result: undefined,
      }),
    ))).resolves.toEqual({ ok: false, code: 'MUTABLE_DRAFT_QUOTA_EXCEEDED' });

    const result = await database.query<{ revision: bigint; summary: string }>(`
      select revision, content_envelope -> 'data' ->> 'summary' as summary
      from workshop_authoring_drafts where draft_id = $1
    `, [draftId], { rowMode: 'object' });
    expect(Number(result.rows[0]?.revision)).toBe(0);
    expect(result.rows[0]?.summary).toBe('');
  });

  it('hard-deletes an unpublished aggregate without letting its creation request resurrect it', async () => {
    await createInitialDraft();
    const before = await readDraft();
    await expect(inTransaction((transaction) => deleteWorkshopUnpublishedPackage(
      actor,
      transaction,
      { schemaVersion: 1, data: { packageRecordId } },
      { generateId: generateAuthoringId },
    ))).resolves.toEqual({
      response: {
        packageRecordId,
        releasedSlug: true,
        reclaimedDraftBytes: expect.any(Number),
        cleanupBatchIds: [],
      },
      cleanupOutboxIds: [],
    });
    await expect(database.query('select 1 from workshop_packages')).resolves.toMatchObject({
      rows: [],
    });
    const usage = await database.query<{ unpublished_content_bytes: bigint }>(
      'select unpublished_content_bytes from workshop_profile_usage where profile_id = $1',
      [profileId],
      { rowMode: 'object' },
    );
    expect(Number(usage.rows[0]?.unpublished_content_bytes)).toBe(0);
    const delayedRetryIds = [
      '019b1022-8a8e-7a86-96e8-3d458ac39700',
      '019b1022-8a8e-7a86-96e8-3d458ac39701',
      '019b1022-8a8e-7a86-96e8-3d458ac39702',
    ][Symbol.iterator]();
    await expect(inTransaction((transaction) => createWorkshopPackageDraft(
      actor,
      transaction,
      'mod',
      createCommand,
      () => delayedRetryIds.next().value!,
    ))).rejects.toMatchObject({ code: 'PACKAGE_NOT_FOUND' });
    await expect(database.query(`
      select package_record_id, work_item_id
      from workshop_package_creation_intents
      where created_by_profile_id = $1 and client_request_id = $2
    `, [profileId, createCommand.data.clientRequestId], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [{ package_record_id: null, work_item_id: null }],
    });
    await expect(readInitialAggregateState()).resolves.toMatchObject({
      packages: 0,
      workflows: 0,
      drafts: 0,
      creationIntents: 1,
      unpublishedContentBytes: 0,
    });

    const replacementIds = [
      '019b1022-8a8e-7a86-96e8-3d458ac39703',
      '019b1022-8a8e-7a86-96e8-3d458ac39704',
      '019b1022-8a8e-7a86-96e8-3d458ac39705',
    ][Symbol.iterator]();
    await expect(inTransaction((transaction) => createWorkshopPackageDraft(
      actor,
      transaction,
      'mod',
      {
        ...createCommand,
        data: {
          ...createCommand.data,
          clientRequestId: '019b1022-8a8e-7a86-96e8-3d458ac39706',
        },
      },
      () => replacementIds.next().value!,
    ))).resolves.toMatchObject({ packageId: before.packageId });
  });

  it('runs its deletion participant before the cascade and hands off its outboxes', async () => {
    await createInitialDraft();
    const participantOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac39710';
    const participant = vi.fn(async (transaction: WorkshopDatabaseTransaction) => {
      // The participant still sees the package whose cascaded rows it hands off.
      const visible = await transaction.execute(
        `select 1 from workshop_packages where package_record_id = '${packageRecordId}'`,
      );
      expect(visible.rows).toHaveLength(1);
      return [participantOutboxId];
    });

    await expect(inTransaction((transaction) => deleteWorkshopUnpublishedPackage(
      actor,
      transaction,
      { schemaVersion: 1, data: { packageRecordId } },
      { generateId: generateAuthoringId, participant },
    ))).resolves.toMatchObject({ cleanupOutboxIds: [participantOutboxId] });
    expect(participant).toHaveBeenCalledWith(expect.anything(), {
      packageRecordId,
      requestedAt: expect.any(Date),
    });
  });

  it('keeps the package when its deletion participant fails or deletion is refused', async () => {
    await createInitialDraft();
    const failing = vi.fn(async () => {
      throw new Error('Participant unavailable');
    });
    await expect(inTransaction((transaction) => deleteWorkshopUnpublishedPackage(
      actor,
      transaction,
      { schemaVersion: 1, data: { packageRecordId } },
      { generateId: generateAuthoringId, participant: failing },
    ))).rejects.toThrow('Participant unavailable');
    await expect(readInitialAggregateState()).resolves.toMatchObject({ packages: 1, drafts: 1 });

    await withReplicaFixtureWrites(database, async () => {
      await database.exec(`
        update workshop_packages
        set first_published_at = '2026-07-18T00:00:00Z'
        where package_record_id = '${packageRecordId}';
      `);
    });
    const refused = vi.fn(async () => []);
    const retryIds = [
      '019b1022-8a8e-7a86-96e8-3d458ac39711',
      '019b1022-8a8e-7a86-96e8-3d458ac39712',
    ][Symbol.iterator]();
    await expect(inTransaction((transaction) => deleteWorkshopUnpublishedPackage(
      actor,
      transaction,
      { schemaVersion: 1, data: { packageRecordId } },
      { generateId: () => retryIds.next().value!, participant: refused },
    ))).rejects.toMatchObject({ code: 'PACKAGE_ALREADY_PUBLISHED' });
    expect(refused).not.toHaveBeenCalled();
  });

  it.each([
    { holder: 'snapshot_source' },
    { holder: 'submission' },
  ] as const)('deletes an unpublished package whose private image has a $holder', async ({ holder }) => {
    await createDraftWithPrivateImage();
    await seedValidatedPrivateImage(holder);
    const generatedIds = [cleanupBatchId, cleanupOutboxId, packageGcOutboxId][Symbol.iterator]();

    await expect(inTransaction((transaction) => deleteWorkshopUnpublishedPackage(
      actor,
      transaction,
      { schemaVersion: 1, data: { packageRecordId } },
      { generateId: () => generatedIds.next().value! },
    ))).resolves.toMatchObject({
      response: { packageRecordId, releasedSlug: true },
      cleanupOutboxIds: [packageGcOutboxId],
    });
    await expect(readPrivateImageAfterPackageDeletion()).resolves.toEqual({
      package_record_id: null,
      reference_count: 0,
      mutable_reference_count: 0,
      allocations: 0,
      snapshot_sources: 0,
      gc_outboxes: 1,
    });
    await expect(readInitialAggregateState()).resolves.toMatchObject({
      packages: 0,
      unpublishedContentBytes: 0,
    });
  });

  it('schedules GC for private images orphaned by an unpublished package cascade', async () => {
    await createDraftWithPrivateImage();
    const generatedIds = [cleanupBatchId, cleanupOutboxId, packageGcOutboxId][Symbol.iterator]();

    await expect(inTransaction((transaction) => deleteWorkshopUnpublishedPackage(
      actor,
      transaction,
      { schemaVersion: 1, data: { packageRecordId } },
      { generateId: () => generatedIds.next().value! },
    ))).resolves.toMatchObject({
      response: { packageRecordId },
      cleanupOutboxIds: [packageGcOutboxId],
    });

    const [orphaned] = (await database.query<{
      package_record_id: string | null;
      reference_count: number;
      unreferenced_at: Date;
      quota_released_at: Date | null;
      unpublished_private_blob_bytes: bigint;
      outbox_id: string;
      available_at: Date;
    }>(`
      select o.package_record_id, o.reference_count, o.unreferenced_at,
        o.quota_released_at, usage.unpublished_private_blob_bytes,
        x.outbox_id, x.available_at
      from workshop_private_image_objects o
      join workshop_cleanup_outbox x on x.aggregate_id = o.private_object_id
      join workshop_profile_usage usage on usage.profile_id = o.owner_profile_id
      where o.private_object_id = $1 and x.topic = 'asset_gc'
    `, [privateObjectId], { rowMode: 'object' })).rows;
    expect(orphaned).toMatchObject({
      package_record_id: null,
      reference_count: 0,
      unreferenced_at: expect.any(Date),
      quota_released_at: null,
      outbox_id: packageGcOutboxId,
      available_at: orphaned!.unreferenced_at,
    });
    expect(Number(orphaned!.unpublished_private_blob_bytes)).toBe(4096);
    await expect(database.query(
      'select 1 from workshop_draft_private_image_references',
    )).resolves.toEqual(expect.objectContaining({ rows: [] }));
  });

  it.each([
    { requestStatus: 'pending', snapshotStatus: undefined },
    { requestStatus: 'failed', snapshotStatus: 'building' },
    { requestStatus: 'failed', snapshotStatus: 'failed' },
  ] as const)(
    'removes an unpublished $requestStatus Registry reservation with $snapshotStatus snapshot',
    async (fixture) => {
      await createInitialDraft();
      await seedRegistryReservation(fixture);
      const cleanupLifecycleIds = [cleanupBatchId, cleanupOutboxId][Symbol.iterator]();

      await expect(inTransaction((transaction) => (
        deleteWorkshopUnpublishedPackage(
          actor,
          transaction,
          { schemaVersion: 1, data: { packageRecordId } },
          { generateId: () => cleanupLifecycleIds.next().value!, generateCleanupRecordId: () => cleanupItemId },
        )
      ))).resolves.toMatchObject({
        response: {
          packageRecordId,
          cleanupBatchIds: [cleanupBatchId],
        },
        cleanupOutboxIds: [cleanupOutboxId],
      });
      await expect(database.query(`
        select
          (select count(*)::int from workshop_registry_publication_requests) requests,
          (select count(*)::int from workshop_registry_snapshots) snapshots,
          (select count(*)::int from workshop_registry_objects) objects,
          (select count(*)::int from workshop_packages) packages,
          (select count(*)::int from workshop_blob_cleanup_sources) cleanup_sources,
          (select count(*)::int from workshop_blob_cleanup_items) cleanup_items,
          (select count(*)::int from workshop_cleanup_outbox) cleanup_outbox
      `, [], { rowMode: 'object' })).resolves.toMatchObject({
        rows: [{
          requests: 0,
          snapshots: 0,
          objects: 0,
          packages: 0,
          cleanup_sources: 1,
          cleanup_items: 1,
          cleanup_outbox: 1,
        }],
      });
      await expect(database.query(`
        select outbox_id, topic, aggregate_id,
          payload -> 'data' ->> 'outboxId' payload_outbox_id,
          payload -> 'data' ->> 'cleanupBatchId' payload_cleanup_batch_id
        from workshop_cleanup_outbox
      `, [], { rowMode: 'object' })).resolves.toMatchObject({
        rows: [{
          outbox_id: cleanupOutboxId,
          topic: 'publication_cleanup',
          aggregate_id: cleanupBatchId,
          payload_outbox_id: cleanupOutboxId,
          payload_cleanup_batch_id: cleanupBatchId,
        }],
      });
      await expect(database.query(`
        select source_object_status, url, download_url, etag, content_type
        from workshop_blob_cleanup_items where cleanup_item_id = $1
      `, [cleanupItemId], { rowMode: 'object' })).resolves.toMatchObject({
        rows: [{
          source_object_status: 'planned',
          url: null,
          download_url: null,
          etag: null,
          content_type: null,
        }],
      });
    },
  );

  it('hands a written Registry ReleaseDocument to BlobCleanup before ledger deletion', async () => {
    await createInitialDraft();
    const { pathname, objectUrl } = await seedRegistryReservation({
      requestStatus: 'failed',
      objectStatus: 'written',
    });

    await expect(inTransaction((transaction) => deleteWorkshopUnpublishedPackage(
      actor,
      transaction,
      { schemaVersion: 1, data: { packageRecordId } },
      { generateId: () => cleanupBatchId, generateCleanupRecordId: () => cleanupItemId },
    ))).resolves.toMatchObject({
      response: { cleanupBatchIds: [cleanupBatchId] },
      cleanupOutboxIds: [cleanupBatchId],
    });
    await expect(database.query(`
      select batch.status, batch.source_publication_count, batch.item_count,
        item.kind, item.source_object_id, item.source_object_status, item.ordinal,
        item.build_plan_hash, item.object_inventory_hash, item.pathname, item.url,
        item.download_url, item.etag, item.sha256, item.byte_length, item.mime_type,
        item.content_type
      from workshop_blob_cleanup_batches batch
      join workshop_blob_cleanup_items item using (cleanup_batch_id)
      where batch.cleanup_batch_id = $1
    `, [cleanupBatchId], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [{
        status: 'pending',
        source_publication_count: 1,
        item_count: 1,
        kind: 'registry_release_document',
        source_object_id: registryObjectId,
        source_object_status: 'written',
        ordinal: 101,
        build_plan_hash: null,
        object_inventory_hash: null,
        pathname,
        url: objectUrl,
        download_url: `${objectUrl}?download=1`,
        etag: 'registry-etag',
        sha256: 'd'.repeat(64),
        byte_length: 128,
        mime_type: 'application/json',
        content_type: 'application/json',
      }],
    });
    await expect(database.query(
      'select 1 from workshop_registry_publication_requests where request_id = $1',
      [registryRequestId],
    )).resolves.toMatchObject({ rows: [] });
    const runtimeCleanup = createDrizzleWorkshopPublicationCleanupPersistence();
    const work = await inTransaction((transaction) => runtimeCleanup.readBatch(
      transaction,
      {
        cleanupBatchId,
        environment: 'preview',
        maxItems: 4,
        maxWorkflowRuns: 4,
        now: new Date('2030-01-01T00:00:00.000Z'),
      },
    ));
    expect(work).toMatchObject({
      kind: 'cleanup',
      items: [{
        sourceObjectId: registryObjectId,
        object: {
          kind: 'registry_release_document',
          mediaType: 'application/json',
        },
      }],
    });
    const item = work.kind === 'cleanup' ? work.items[0] : undefined;
    if (!item) throw new Error('Expected one pending cleanup item');
    await expect(inTransaction((transaction) => runtimeCleanup.recordItemDeleted(
      transaction,
      {
        cleanupBatchId,
        cleanupItemId: item.cleanupItemId,
        now: new Date('2030-01-01T00:00:02.000Z'),
      },
    ))).resolves.toBeUndefined();
    await expect(database.query(`
      select batch.deleted_item_count, item.status
      from workshop_blob_cleanup_batches batch
      join workshop_blob_cleanup_items item using (cleanup_batch_id)
      where batch.cleanup_batch_id = $1
    `, [cleanupBatchId], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [{ deleted_item_count: 1, status: 'deleted' }],
    });
    await expect(inTransaction((transaction) => runtimeCleanup.completeBatch(
      transaction,
      {
        cleanupBatchId,
        now: new Date('2030-01-01T00:00:02.000Z'),
      },
    ))).resolves.toBe('completed');
    await expect(database.query(
      'select status from workshop_blob_cleanup_batches where cleanup_batch_id = $1',
      [cleanupBatchId],
      { rowMode: 'object' },
    )).resolves.toMatchObject({ rows: [{ status: 'succeeded' }] });
  });

  it('adds a Registry ReleaseDocument to the batch its publication objects opened', async () => {
    await createInitialDraft();
    const { publication, pathname: releaseDocumentPathname } = await seedRegistryReservation({
      requestStatus: 'failed',
      objectStatus: 'written',
      publicationObject: 'asset_written',
    });
    const cleanupLifecycleIds = [cleanupBatchId, cleanupOutboxId][Symbol.iterator]();
    const cleanupRecordIds = [cleanupItemId, cleanupRunId][Symbol.iterator]();

    await expect(inTransaction((transaction) => deleteWorkshopUnpublishedPackage(
      actor,
      transaction,
      { schemaVersion: 1, data: { packageRecordId } },
      {
        generateId: () => cleanupLifecycleIds.next().value!,
        generateCleanupRecordId: () => cleanupRecordIds.next().value!,
      },
    ))).resolves.toMatchObject({
      response: { cleanupBatchIds: [cleanupBatchId] },
      cleanupOutboxIds: [cleanupOutboxId],
    });

    await expect(database.query(`
      select
        (select count(*)::int from workshop_blob_cleanup_batches) batches,
        (select count(*)::int from workshop_cleanup_outbox) cleanup_outbox,
        (select count(*)::int from workshop_registry_publication_requests) requests,
        (select count(*)::int from workshop_registry_objects) registry_objects
    `, [], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [{ batches: 1, cleanup_outbox: 1, requests: 0, registry_objects: 0 }],
    });
    await expect(database.query(`
      select batch.store, batch.status, batch.source_publication_count, batch.item_count,
        (select array_agg(source.source_release_publication_id)
          from workshop_blob_cleanup_sources source
          where source.cleanup_batch_id = batch.cleanup_batch_id) source_publication_ids
      from workshop_blob_cleanup_batches batch
      where batch.cleanup_batch_id = $1
    `, [cleanupBatchId], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [{
        store: 'mixed',
        status: 'pending',
        source_publication_count: 1,
        item_count: 2,
        source_publication_ids: [releasePublicationId],
      }],
    });
    await expect(database.query(`
      select cleanup_item_id, kind, source_object_id, ordinal, pathname
      from workshop_blob_cleanup_items
      where cleanup_batch_id = $1
      order by ordinal
    `, [cleanupBatchId], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [
        {
          cleanup_item_id: cleanupItemId,
          kind: 'asset',
          source_object_id: publicationObjectId,
          ordinal: 0,
          pathname: publication.pathname,
        },
        {
          cleanup_item_id: cleanupRunId,
          kind: 'registry_release_document',
          source_object_id: registryObjectId,
          ordinal: 101,
          pathname: releaseDocumentPathname,
        },
      ],
    });
  });

  it.each([
    { requestStatus: 'running', snapshotStatus: undefined },
    { requestStatus: 'failed', snapshotStatus: 'ready' },
  ] as const)(
    'returns a retryable in-progress conflict for $requestStatus/$snapshotStatus Registry state',
    async (fixture) => {
      await createInitialDraft();
      await seedRegistryReservation(fixture);

      await expect(inTransaction((transaction) => deleteWorkshopUnpublishedPackage(
        actor,
        transaction,
        { schemaVersion: 1, data: { packageRecordId } },
        { generateId: generateAuthoringId },
      ))).rejects.toMatchObject({ code: 'PACKAGE_WORKFLOW_ACTIVE' });
      await expect(database.query(`
        select package.package_record_id, request.status request_status,
          snapshot.status snapshot_status
        from workshop_packages package
        join workshop_registry_publication_requests request
          on request.package_record_id = package.package_record_id
        left join workshop_registry_snapshots snapshot using (request_id)
        where package.package_record_id = $1
      `, [packageRecordId], { rowMode: 'object' })).resolves.toMatchObject({
        rows: [{
          package_record_id: packageRecordId,
          request_status: fixture.requestStatus,
          snapshot_status: fixture.snapshotStatus ?? null,
        }],
      });
    },
  );

  it('preserves succeeded/published Registry history after pointer CAS', async () => {
    await createInitialDraft();
    await seedRegistryReservation({
      requestStatus: 'succeeded',
      snapshotStatus: 'published',
      objectStatus: 'verified',
    });

    await expect(inTransaction((transaction) => deleteWorkshopUnpublishedPackage(
      actor,
      transaction,
      { schemaVersion: 1, data: { packageRecordId } },
      { generateId: generateAuthoringId },
    ))).rejects.toMatchObject({ code: 'PACKAGE_ALREADY_PUBLISHED' });
    await expect(database.query(`
      select request.status request_status, snapshot.status snapshot_status,
        object.status object_status
      from workshop_registry_publication_requests request
      join workshop_registry_snapshots snapshot using (request_id)
      join workshop_registry_objects object
        on object.release_publication_id = request.release_publication_id
      where request.request_id = $1
    `, [registryRequestId], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [{
        request_status: 'succeeded',
        snapshot_status: 'published',
        object_status: 'verified',
      }],
    });
  });

  it('refuses to reclaim quota from a Draft with poisoned persistence identity', async () => {
    await createInitialDraft();
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_authoring_drafts
        set payload_bytes = payload_bytes + 1
        where draft_id = $1
      `, [draftId]);
    });

    await expect(inTransaction((transaction) => deleteWorkshopUnpublishedPackage(
      actor,
      transaction,
      { schemaVersion: 1, data: { packageRecordId } },
      { generateId: generateAuthoringId },
    ))).rejects.toMatchObject({ code: 'DRAFT_DATA_INVALID' });
    await expect(database.query(
      'select package_record_id from workshop_packages where package_record_id = $1',
      [packageRecordId],
      { rowMode: 'object' },
    )).resolves.toMatchObject({ rows: [{ package_record_id: packageRecordId }] });
  });

  it('hands off object identity without waiting for a historical failed Workflow', async () => {
    await createInitialDraft();
    const {
      buildPlanHash,
      objectInventoryHash,
      packageId,
      pathname,
    } = await seedPublicationCleanupSource('artifact');

    const generatedCleanupIds = [cleanupItemId, cleanupRunId][Symbol.iterator]();
    await expect(inTransaction((transaction) => deleteWorkshopUnpublishedPackage(
      actor,
      transaction,
      { schemaVersion: 1, data: { packageRecordId } },
      { generateId: () => cleanupBatchId, generateCleanupRecordId: () => generatedCleanupIds.next().value! },
    ))).resolves.toMatchObject({
      response: {
        packageRecordId,
        cleanupBatchIds: [cleanupBatchId],
      },
      cleanupOutboxIds: [cleanupBatchId],
    });

    await expect(database.query(`
      select batch.source_package_record_id, batch.status, batch.source_publication_count,
        batch.item_count, batch.pending_workflow_run_ids, source.source_release_publication_id,
        item.cleanup_item_id, item.source_object_id, item.source_object_status,
        item.ordinal, item.build_plan_hash, item.object_inventory_hash,
        item.owner_package_record_id, item.owner_package_id, item.owner_version,
        item.environment, item.store_identity, item.public_origin, item.pathname,
        item.url, item.etag
      from workshop_blob_cleanup_batches batch
      join workshop_blob_cleanup_sources source using (cleanup_batch_id)
      join workshop_blob_cleanup_items item using (cleanup_batch_id)
      where batch.cleanup_batch_id = $1
    `, [cleanupBatchId], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [{
        source_package_record_id: packageRecordId,
        status: 'pending',
        source_publication_count: 1,
        item_count: 1,
        pending_workflow_run_ids: [],
        source_release_publication_id: releasePublicationId,
        cleanup_item_id: cleanupItemId,
        source_object_id: publicationObjectId,
        source_object_status: 'planned',
        ordinal: 0,
        build_plan_hash: buildPlanHash,
        object_inventory_hash: objectInventoryHash,
        owner_package_record_id: packageRecordId,
        owner_package_id: packageId,
        owner_version: '1.0.0',
        environment: 'preview',
        store_identity: 'workshop-preview-blob-private',
        public_origin: 'https://public.example',
        pathname,
        url: null,
        etag: null,
      }],
    });
    await expect(database.query(
      'select 1 from workshop_packages where package_record_id = $1',
      [packageRecordId],
    )).resolves.toMatchObject({ rows: [] });
    await expect(database.query(
      'select 1 from workshop_release_publications where release_publication_id = $1',
      [releasePublicationId],
    )).resolves.toMatchObject({ rows: [] });
    await expect(database.query(
      'select 1 from workshop_publication_builds where build_id = $1',
      [publicationBuildId],
    )).resolves.toMatchObject({ rows: [] });
  });

  it('hands off a package-shared image of two publications as two items under one key and deletes it once', async () => {
    await createInitialDraft();
    await seedSharedImagePublications();
    const cleanupRecordIds = [cleanupItemId, cleanupRunId][Symbol.iterator]();
    await expect(inTransaction((transaction) => deleteWorkshopUnpublishedPackage(
      actor,
      transaction,
      { schemaVersion: 1, data: { packageRecordId } },
      { generateId: () => cleanupBatchId, generateCleanupRecordId: () => cleanupRecordIds.next().value! },
    ))).resolves.toMatchObject({
      response: { packageRecordId, cleanupBatchIds: [cleanupBatchId] },
    });
    await expect(database.query(`
      select batch.status, batch.source_publication_count, batch.item_count,
        item.source_release_publication_id, item.owner_version, item.pathname,
        item.url, item.etag
      from workshop_blob_cleanup_batches batch
      join workshop_blob_cleanup_items item using (cleanup_batch_id)
      where batch.cleanup_batch_id = $1
      order by item.owner_version
    `, [cleanupBatchId], { rowMode: 'object' })).resolves.toMatchObject({
      rows: sharedImageSources.map((source) => ({
        status: 'pending',
        source_publication_count: 2,
        item_count: 2,
        source_release_publication_id: source.releasePublicationId,
        owner_version: source.version,
        pathname: sharedImagePathname,
        url: sharedImageUrl,
        etag: 'shared-image-etag',
      })),
    });

    // The public Store holds the one shared image and its OG derivative.
    const ogPathname = sharedImagePathname.replace(/\.webp$/u, '.og-512w-q88.jpg');
    const stored = new Set([sharedImagePathname, ogPathname]);
    const metadata = () => ({
      pathname: sharedImagePathname,
      url: sharedImageUrl,
      downloadUrl: workshopPublicDownloadUrl(sharedImageUrl),
      contentType: 'image/webp',
      contentDisposition: 'inline',
      cacheControl: 'public, max-age=31536000',
      etag: 'shared-image-etag',
      size: sharedImageBytes.byteLength,
      uploadedAt: new Date('2026-07-19T00:00:00.000Z'),
    });
    const head = vi.fn(async (target: string) => (
      target === sharedImagePathname && stored.has(target) ? metadata() : null
    ));
    const get = vi.fn(async (target: string) => (
      target === sharedImagePathname && stored.has(target) ? {
        stream: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(Uint8Array.from(sharedImageBytes));
            controller.close();
          },
        }),
        metadata: metadata(),
      } : null
    ));
    const deleteObject = vi.fn(async (target: string) => {
      stored.delete(target);
    });
    const cleanup = createWorkshopPublicationCleanupService({
      persistence: createDrizzleWorkshopPublicationCleanupPersistence(),
      runTransaction: inTransaction,
      blobPlatform: {
        environment: 'preview',
        publicStore: { access: 'public', head, get, delete: deleteObject, put: vi.fn() },
        privateStore: { access: 'private', head: vi.fn(), get: vi.fn(), delete: vi.fn(), put: vi.fn() },
      } as unknown as Parameters<typeof createWorkshopPublicationCleanupService>[0]['blobPlatform'],
      workflow: { readStatus: async () => 'failed' },
    });
    await expect(cleanup.runCleanupById(cleanupBatchId, {
      deadlineAt: Date.now() + 10 * 60 * 1_000,
    })).resolves.toEqual({ status: 'completed' });

    expect(deleteObject.mock.calls.filter(([target]) => target === sharedImagePathname)).toHaveLength(1);
    expect(deleteObject).toHaveBeenCalledWith(ogPathname, expect.anything());
    expect([...stored]).toEqual([]);
    await expect(database.query(`
      select batch.status, batch.deleted_item_count,
        array_agg(item.status::text order by item.owner_version) item_statuses
      from workshop_blob_cleanup_batches batch
      join workshop_blob_cleanup_items item using (cleanup_batch_id)
      where batch.cleanup_batch_id = $1
      group by batch.status, batch.deleted_item_count
    `, [cleanupBatchId], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [{ status: 'succeeded', deleted_item_count: 2, item_statuses: ['deleted', 'deleted'] }],
    });
  });

  it('fails closed before hard deletion when a frozen cleanup plan hash is corrupt', async () => {
    await createInitialDraft();
    await seedPublicationCleanupSource('artifact');
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_release_publications
        set input_hash = $2
        where release_publication_id = $1
      `, [releasePublicationId, '0'.repeat(64)]);
    });

    const generatedCleanupIds = [cleanupItemId, cleanupRunId][Symbol.iterator]();
    await expect(inTransaction((transaction) => deleteWorkshopUnpublishedPackage(
      actor,
      transaction,
      { schemaVersion: 1, data: { packageRecordId } },
      { generateId: () => cleanupBatchId, generateCleanupRecordId: () => generatedCleanupIds.next().value! },
    ))).rejects.toThrow('failed its frozen build-plan hash');
    await expect(database.query(
      'select 1 from workshop_packages where package_record_id = $1',
      [packageRecordId],
    )).resolves.toMatchObject({ rows: [{}] });
    await expect(database.query(
      'select 1 from workshop_blob_cleanup_batches where cleanup_batch_id = $1',
      [cleanupBatchId],
    )).resolves.toMatchObject({ rows: [] });
  });

  it.each(['planned', 'written'] as const)(
    'preserves a %s normalized asset identity in the independent cleanup ledger',
    async (sourceStatus) => {
      await createInitialDraft();
      const {
          pathname,
        cleanupAssetSha256,
        cleanupAssetBlobId,
        objectUrl,
        objectDownloadUrl,
      } = await seedPublicationCleanupSource(`asset_${sourceStatus}`);
      const generatedCleanupIds = [cleanupItemId, cleanupRunId][Symbol.iterator]();

      await expect(inTransaction((transaction) => deleteWorkshopUnpublishedPackage(
        actor,
        transaction,
        { schemaVersion: 1, data: { packageRecordId } },
        { generateId: () => cleanupBatchId, generateCleanupRecordId: () => generatedCleanupIds.next().value! },
      ))).resolves.toMatchObject({
        response: { cleanupBatchIds: [cleanupBatchId] },
        cleanupOutboxIds: [cleanupBatchId],
      });

      const result = await database.query<{
        kind: string;
        asset_id: string;
        source_object_status: string;
        pathname: string;
        blob_id: string;
        sha256: string;
        byte_length: bigint;
        normalizer_version: string;
        mime_type: string;
        width: number;
        height: number;
        url: string | null;
        download_url: string | null;
        etag: string | null;
        content_type: string | null;
        pending_workflow_run_ids: string[];
      }>(`
        select item.kind, item.asset_id, item.source_object_status, item.pathname,
          item.blob_id, item.sha256, item.byte_length, item.normalizer_version,
          item.mime_type, item.width, item.height, item.url, item.download_url,
          item.etag, item.content_type, batch.pending_workflow_run_ids
        from workshop_blob_cleanup_items item
        join workshop_blob_cleanup_batches batch using (cleanup_batch_id)
        where item.cleanup_batch_id = $1
      `, [cleanupBatchId], { rowMode: 'object' });
      const item = result.rows[0];
      expect(item).toMatchObject({
        kind: 'asset',
        asset_id: cleanupAssetId,
        source_object_status: sourceStatus,
        pathname,
        blob_id: cleanupAssetBlobId,
        sha256: cleanupAssetSha256,
        normalizer_version: 'static-lossless-webp-v3',
        mime_type: 'image/webp',
        width: 640,
        height: 960,
        url: sourceStatus === 'written' ? objectUrl : null,
        download_url: sourceStatus === 'written' ? objectDownloadUrl : null,
        etag: sourceStatus === 'written' ? 'asset-etag' : null,
        content_type: sourceStatus === 'written' ? 'image/webp' : null,
        pending_workflow_run_ids: [],
      });
      expect(Number(item?.byte_length)).toBe(12_345);
    },
  );

  it.each(['none', 'artifact'] as const)(
    'retains the running attempt\'s Workflow instance only for a planned object: %s',
    async (object) => {
      await createInitialDraft();
      await seedPublicationCleanupSource(object);
      await withReplicaFixtureWrites(database, async () => {
        await database.query(`
          update workshop_publication_attempts
          set status = 'running', finished_at = null, failure_envelope = null, failure_hash = null
          where attempt_id = $1
        `, [publicationAttemptId]);
        await database.query(`
          update workshop_release_publications set status = 'running', active_attempt_id = $2
          where release_publication_id = $1
        `, [releasePublicationId, publicationAttemptId]);
      });

      await expect(inTransaction((transaction) => deleteWorkshopUnpublishedPackage(
        actor,
        transaction,
        { schemaVersion: 1, data: { packageRecordId } },
        { generateId: () => cleanupBatchId, generateCleanupRecordId: () => cleanupItemId },
      ))).resolves.toMatchObject({
        cleanupOutboxIds: object === 'artifact' ? [cleanupBatchId] : [],
      });
      await expect(database.query(`
        select status, pending_workflow_run_ids from workshop_blob_cleanup_batches
        where cleanup_batch_id = $1
      `, [cleanupBatchId], { rowMode: 'object' })).resolves.toMatchObject({
        rows: object === 'artifact' ? [{
          status: 'waiting_for_workflows',
          pending_workflow_run_ids: [`publication-${publicationAttemptId}`],
        }] : [],
      });
    },
  );

  it('refuses to hard-delete a package once first publication is recorded', async () => {
    await createInitialDraft();
    await withReplicaFixtureWrites(database, async () => {
      await database.exec(`
        update workshop_packages
        set first_published_at = '2026-07-18T00:00:00Z'
        where package_record_id = '${packageRecordId}';
      `);
    });
    await expect(inTransaction((transaction) => deleteWorkshopUnpublishedPackage(
      actor,
      transaction,
      { schemaVersion: 1, data: { packageRecordId } },
      { generateId: generateAuthoringId },
    ))).rejects.toMatchObject({ code: 'PACKAGE_ALREADY_PUBLISHED' });
    const packages = await database.query<{ count: bigint }>(
      'select count(*)::bigint as count from workshop_packages',
      [],
      { rowMode: 'object' },
    );
    expect(Number(packages.rows[0]?.count)).toBe(1);
  });
});


describe('inline opening preset authoring persistence', () => {
  it('saves a preset-only package and preserves it through an old scoped edit with revision CAS', async () => {
    await createInitialDraft();
    const presetId = 'entry_01890d57-02d8-7cc1-98a1-123456789ad1';
    const openingPresets = { [presetId]: { displayName: '山中人', scope: 'partial' as const, values: { protagonist: { identity: '来自山林' } } } };
    const saved = await inTransaction((transaction) => updateWorkshopDraftOpeningPresets(actor, transaction, { schemaVersion: 2, data: { draftId, expectedRevision: 0, openingPresets, openingPresetOrder: [presetId] } }));
    expect(saved.revision).toBe(1);
    const first = await readDraft();
    expect(first.draft.openingPresets).toEqual(openingPresets);
    expect(first.draft.entries).toEqual({});
    expect(first.draft.dependencies).toEqual({});
    await inTransaction((transaction) => updateWorkshopDraftBasic(actor, transaction, { schemaVersion: 1, data: { draftId, expectedRevision: 1, version: '1.0.0', displayName: '新标题', summary: '保留预设', tags: [] } }));
    const second = await readDraft();
    expect(second.draft.openingPresets).toEqual(openingPresets);
    expect(second.draft.ordering.openingPresetOrder).toEqual([presetId]);
    await expect(inTransaction((transaction) => updateWorkshopDraftOpeningPresets(actor, transaction, { schemaVersion: 2, data: { draftId, expectedRevision: 1, openingPresets: {}, openingPresetOrder: [] } }))).rejects.toMatchObject({ code: 'DRAFT_REVISION_CONFLICT' });
    expect((await readDraft()).draft.openingPresets).toEqual(openingPresets);
  });
});
