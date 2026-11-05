import { createHash } from 'node:crypto';

import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
} from '@daoyuan/domain/assets';
import {
  createBlankAuthoringDraft,
} from '@daoyuan/editor/domain/blank-draft';
import {
  createDraftEntry,
} from '@daoyuan/editor/domain/entry-mutations';
import {
  projectSubmissionContentToAuthoringDraft,
  type WorkshopAuthoringMode,
} from '@daoyuan/editor/authoring/domain';
import {
  WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES,
} from '@daoyuan/editor/domain/section-size';
import {
  WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/workshop-governance/identity/server';
import {
  submissionContentEnvelopeSchemaV1,
} from '@daoyuan/domain/submission/content';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  withReplicaFixtureWrites,
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';

import { decodeAuthoringDraftFromStorage } from '@daoyuan/editor/drafts';
import { createDraftFromRejectedSubmission } from './rejected-revision';

const ownerProfileId = '01890d57-02d8-7cc1-98a1-123456789a01';
const otherProfileId = '01890d57-02d8-7cc1-98a1-123456789a02';
const reviewerProfileId = '01890d57-02d8-7cc1-98a1-123456789a03';
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789a04';
const sourceWorkItemId = '01890d57-02d8-7cc1-98a1-123456789a05';
const sourceDraftId = '01890d57-02d8-7cc1-98a1-123456789a06';
const snapshotId = '01890d57-02d8-7cc1-98a1-123456789a07';
const validationRunId = '01890d57-02d8-7cc1-98a1-123456789a08';
const submissionId = '01890d57-02d8-7cc1-98a1-123456789a09';
const decisionId = '01890d57-02d8-7cc1-98a1-123456789a10';
const auditEventId = '01890d57-02d8-7cc1-98a1-123456789a11';
const nextWorkItemId = '01890d57-02d8-7cc1-98a1-123456789a12';
const nextDraftId = '01890d57-02d8-7cc1-98a1-123456789a13';
const alternateWorkItemId = '01890d57-02d8-7cc1-98a1-123456789a14';
const alternateDraftId = '01890d57-02d8-7cc1-98a1-123456789a15';
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a16';
const privateAssetId = 'asset_01890d57-02d8-7cc1-98a1-123456789a17';
const inheritedAssetId = 'asset_01890d57-02d8-7cc1-98a1-123456789a18';
const privateObjectId = '01890d57-02d8-7cc1-98a1-123456789a19';
const sourceUploadIntentId = '01890d57-02d8-7cc1-98a1-123456789a20';
const baseReleaseId = '01890d57-02d8-7cc1-98a1-123456789a21';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const otherPublisherId = `pub_v1_${'b'.repeat(32)}`;
const reviewerPublisherId = `pub_v1_${'c'.repeat(32)}`;
const snapshotHash = 'b'.repeat(64);
const reportHash = 'd'.repeat(64);
const detailsHash = 'e'.repeat(64);
const privateSha256 = 'f'.repeat(64);
const inheritedSha256 = '1'.repeat(64);
const privateBlobId = `sha256:${privateSha256}`;
const inheritedBlobId = `sha256:${inheritedSha256}`;
const privateByteLength = 4_096;

const ownerActor: WorkshopActor = {
  profileId: ownerProfileId,
  publisherId,
  status: 'active',
  roles: [],
};
const foreignActor: WorkshopActor = {
  profileId: otherProfileId,
  publisherId: otherPublisherId,
  status: 'active',
  roles: ['admin'],
};

async function seedUploadReservations(totalReservedBytes: number): Promise<void> {
  if (totalReservedBytes === 0) return;
  const intentCount = 8;
  if (totalReservedBytes % intentCount !== 0) {
    throw new RangeError('Upload reservation fixture must divide into equal intents');
  }
  const reservedBytes = totalReservedBytes / intentCount;
  const declaredByteLength = reservedBytes - WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES;
  if (declaredByteLength < 1 || declaredByteLength > WORKSHOP_RAW_IMAGE_MAX_BYTES) {
    throw new RangeError('Upload reservation fixture exceeds one intent budget');
  }
  for (let index = 0; index < intentCount; index += 1) {
    const uploadIntentId = `01890d57-02d8-7cc1-98a1-123456789b0${index}`;
    const clientRequestId = `01890d57-02d8-7cc1-98a1-123456789c0${index}`;
    const reservedObjectId = `01890d57-02d8-7cc1-98a1-123456789d0${index}`;
    await testDatabase.database.query(`
      insert into workshop_image_upload_intents (
        upload_intent_id, client_request_id, owner_profile_id,
        package_record_id, draft_id, environment, declared_byte_length,
        declared_media_type, reserved_bytes, private_object_id,
        upload_deadline_at
      ) values (
        $1, $2, $3, $4, $5, 'preview', $6, 'image/png', $7, $8,
        now() + interval '3 minutes'
      )
    `, [
      uploadIntentId,
      clientRequestId,
      ownerProfileId,
      packageRecordId,
      sourceDraftId,
      declaredByteLength,
      reservedBytes,
      reservedObjectId,
    ]);
  }
}

type SeedOptions = Readonly<{
  authoringMode?: WorkshopAuthoringMode;
  packageType?: 'dlc' | 'mod';
  decisionOutcome?: 'approved' | 'rejected';
  workItemStatus?: 'awaiting_review' | 'rejected';
  unpublishedContentBytes?: number;
  privateBlobReservedBytes?: number;
  privateObjectSha256?: string;
  entryContent?: string;
}>;

let testDatabase: WorkshopPGliteTestDatabase;

function packageIdentity(packageType: 'dlc' | 'mod') {
  if (packageType === 'dlc') {
    return {
      type: packageType,
      id: 'dlc:daoyuan.snow',
      name: 'daoyuan.snow',
      version: '1.2.3',
      displayName: 'Snow Workshop',
    } as const;
  }
  return {
    type: packageType,
    id: `mod:${publisherId}.snow`,
    name: `${publisherId}.snow`,
    version: '1.2.3',
    displayName: 'Snow Workshop',
    publisherId,
  } as const;
}

function createSubmissionEnvelope(
  packageType: 'dlc' | 'mod',
  entryContent = '',
) {
  const fixtureDraft = createDraftEntry(
    createBlankAuthoringDraft('Snow Workshop'),
    { type: 'worldbook', label: 'Snow' },
    {
      entryId: () => entryId,
      regexId: () => '123e4567-e89b-42d3-a456-426614174000',
    },
  ).draft;
  const fixtureEntry = fixtureDraft.entries[entryId];
  if (!fixtureEntry || fixtureEntry.type !== 'worldbook') {
    throw new Error('Validation fixture must contain one Worldbook entry');
  }
  const entry = {
    ...fixtureEntry,
    content: {
      ...fixtureEntry.content,
      worldbook: { ...fixtureEntry.content.worldbook, content: entryContent },
    },
  };
  return submissionContentEnvelopeSchemaV1.parse({
    schemaVersion: 1,
    data: {
      package: packageIdentity(packageType),
      summary: 'A rejected package that is ready for revision.',
      tags: ['story'],
      dependencies: { 'daoyuan.core': '^5.2.0' },
      conflicts: { 'mod:legacy.snow': '<2.0.0' },
      entries: { [entryId]: entry },
      ordering: {
        worldbookOrder: [entryId],
        regexOrder: [],
        styleOrder: ['assets/theme.css'],
      },
      readme: '# Snow\n\n![Portrait](./assets/portrait.webp)\n',
      styles: {
        'assets/theme.css': '.snow { background: url("./legacy.webp"); }',
      },
      assets: {
        [privateAssetId]: {
          label: 'Portrait',
          path: 'assets/portrait.webp',
          blobId: privateBlobId,
          source: {
            kind: 'draft_private',
            environment: 'preview',
            privateObjectId,
            blobId: privateBlobId,
            sha256: privateSha256,
            mimeType: 'image/webp',
            normalizerVersion: 'static-lossless-webp-v3',
            width: 64,
            height: 96,
            byteLength: privateByteLength,
            blurDataURL: 'data:image/webp;base64,AAAA',
          },
        },
        [inheritedAssetId]: {
          label: 'Legacy',
          path: 'assets/legacy.webp',
          blobId: inheritedBlobId,
          source: {
            kind: 'inherited_release',
            environment: 'preview',
            releaseId: baseReleaseId,
            assetId: inheritedAssetId,
            blobId: inheritedBlobId,
            sha256: inheritedSha256,
            mimeType: 'image/webp',
            normalizerVersion: 'static-lossless-webp-v3',
            width: 128,
            height: 128,
            byteLength: 8_192,
            blurDataURL: 'data:image/webp;base64,AAAA',
          },
        },
      },
    },
  });
}

function encodeEnvelope(envelope: unknown) {
  const canonicalJson = requireCanonicalJson(envelope);
  const bytes = Buffer.from(canonicalJson, 'utf8');
  return {
    contentHash: createHash('sha256').update(bytes).digest('hex'),
    payloadBytes: bytes.byteLength,
  };
}

async function seedRejectedSubmission(options: SeedOptions = {}) {
  const packageType = options.packageType ?? 'mod';
  const decisionOutcome = options.decisionOutcome ?? 'rejected';
  const workItemStatus = options.workItemStatus ?? 'rejected';
  const envelope = createSubmissionEnvelope(packageType, options.entryContent);
  const encoded = encodeEnvelope(envelope);
  const targetContentBytes = packageType === 'mod' ? encoded.payloadBytes : 0;
  const unpublishedContentBytes = options.unpublishedContentBytes
    ?? targetContentBytes;
  const fillerContentBytes = unpublishedContentBytes - targetContentBytes;
  if (fillerContentBytes < 0) {
    throw new Error('Rejected revision fixture content usage cannot undercount its target');
  }
  const packageId = packageIdentity(packageType).id;
  const objectSha256 = options.privateObjectSha256 ?? privateSha256;
  const decisionDetails = decisionOutcome === 'rejected'
    ? {
        schemaVersion: 1,
        data: {
          outcome: decisionOutcome,
          reason: 'Clarify the package summary.',
          feedback: [],
        },
      }
    : { schemaVersion: 1, data: { outcome: decisionOutcome, note: null } };

  await withReplicaFixtureWrites(testDatabase.database, async () => {
    await testDatabase.database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name, public_display_name
      ) values
        ($1, $2, $3, 'owner', 'Owner', 'Owner'),
        ($4, $5, $6, 'other', 'Other', 'Other'),
        ($7, $8, $9, 'reviewer', 'Reviewer', 'Reviewer')
    `, [
      ownerProfileId,
      `dsk_v1_${'a'.repeat(64)}`,
      publisherId,
      otherProfileId,
      `dsk_v1_${'b'.repeat(64)}`,
      otherPublisherId,
      reviewerProfileId,
      `dsk_v1_${'c'.repeat(64)}`,
      reviewerPublisherId,
    ]);
    await testDatabase.database.query(`
      insert into workshop_profile_usage (
        profile_id, unpublished_content_bytes, unpublished_private_blob_bytes, private_blob_reserved_bytes
      ) values
        ($1, $2, $3, $4), ($5, 0, 0, 0), ($6, 0, 0, 0)
    `, [
      ownerProfileId,
      unpublishedContentBytes,
      privateByteLength,
      options.privateBlobReservedBytes ?? 0,
      otherProfileId,
      reviewerProfileId,
    ]);
    await seedUploadReservations(options.privateBlobReservedBytes ?? 0);
    await testDatabase.database.query(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id,
        created_by_profile_id, first_published_at, authoring_mode
      ) values (
        $1, $2::workshop_package_type, 'snow',
        case when $2 = 'mod' then $3::uuid else null end,
        case when $2 = 'mod' then $4 else null end,
        $3, '2026-07-18T00:00:00Z', $5
      )
    `, [packageRecordId, packageType, ownerProfileId, publisherId, options.authoringMode ?? 'full']);
    await testDatabase.database.query(`
      insert into workshop_package_releases (
        release_id, release_publication_id, build_id, package_record_id,
        content_hash, version, display_name, summary, tags, environment,
        manifest_envelope, manifest_hash, manifest_byte_length,
        signature_algorithm, signing_key_id, trust_domain, artifact_object_id,
        published_at
      ) values (
        $1, '01890d57-02d8-7cc1-98a1-123456789a23',
        '01890d57-02d8-7cc1-98a1-123456789a24',
        $2, $3, '1.0.0', 'Snow Workshop', 'A released Snow package.',
        $4::text[], 'preview',
        '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb, $5, 1,
        'Ed25519', 'preview-key', 'preview',
        '01890d57-02d8-7cc1-98a1-123456789a26', '2026-07-18T00:00:00Z'
      )
    `, [
      baseReleaseId,
      packageRecordId,
      encoded.contentHash,
      envelope.data.tags,
      '6'.repeat(64),
    ]);
    await testDatabase.database.query(`
      insert into workshop_package_version_workflows (
        work_item_id, package_record_id, base_release_id,
        status, created_by_profile_id, completed_at
      ) values (
        $1, $2, $3, $4::workshop_work_item_status, $5,
        case when $4 = 'rejected' then statement_timestamp() else null end
      )
    `, [
      sourceWorkItemId,
      packageRecordId,
      baseReleaseId,
      workItemStatus,
      ownerProfileId,
    ]);
    if (fillerContentBytes > 0) {
      await testDatabase.database.query(`
        insert into workshop_packages (
          package_record_id, type, slug, owner_profile_id, publisher_id,
          created_by_profile_id
        ) values (
          '01890d57-02d8-7cc1-98a1-123456789a30', 'mod', 'quota_filler',
          $1, $2, $1
        )
      `, [ownerProfileId, publisherId]);
      await testDatabase.database.query(`
        insert into workshop_package_version_workflows (
          work_item_id, package_record_id, status, created_by_profile_id
        ) values (
          '01890d57-02d8-7cc1-98a1-123456789a31',
          '01890d57-02d8-7cc1-98a1-123456789a30',
          'draft', $1
        )
      `, [ownerProfileId]);
      await testDatabase.database.query(`
        insert into workshop_authoring_drafts (
          draft_id, work_item_id, content_envelope, content_hash,
          payload_bytes, base_content_hash, base_payload_bytes,
          created_by_profile_id, updated_by_profile_id
        ) values (
          '01890d57-02d8-7cc1-98a1-123456789a32',
          '01890d57-02d8-7cc1-98a1-123456789a31',
          '{"schemaVersion":1,"data":{}}'::jsonb, $2, $3, $2, $3, $1, $1
        )
      `, [ownerProfileId, '3'.repeat(64), fillerContentBytes]);
      await testDatabase.database.query(`
        insert into workshop_unpublished_quota_allocations (
          package_record_id, work_item_id, content_owner_profile_id, content_bytes
        ) values (
          '01890d57-02d8-7cc1-98a1-123456789a30',
          '01890d57-02d8-7cc1-98a1-123456789a31', $1, $2
        )
      `, [ownerProfileId, fillerContentBytes]);
    }
    await testDatabase.database.query(`
      insert into workshop_package_entry_identities (entry_id, package_record_id)
      values ($1, $2)
    `, [entryId.slice('entry_'.length), packageRecordId]);
    await testDatabase.database.query(`
      insert into workshop_package_asset_identities (asset_id, package_record_id)
      values ($1, $3), ($2, $3)
    `, [
      privateAssetId.slice('asset_'.length),
      inheritedAssetId.slice('asset_'.length),
      packageRecordId,
    ]);
    await testDatabase.database.query(`
      insert into workshop_validation_snapshots (
        snapshot_id, package_record_id, work_item_id, draft_id, revision,
        source_draft_hash, snapshot_hash, content_envelope, payload_bytes,
        created_by_profile_id, created_at
      ) values (
        $1, $2, $3, $4, 7, $5, $6, $7::jsonb, 1, $8,
        '2026-07-18T01:00:00Z'
      )
    `, [
      snapshotId,
      packageRecordId,
      sourceWorkItemId,
      sourceDraftId,
      encoded.contentHash,
      snapshotHash,
      JSON.stringify({
        schemaVersion: 1,
        data: {
          catalogHash: snapshotHash,
          trustedCatalog: { schemaVersion: 1, data: {} },
          assetSources: {},
        },
      }),
      ownerProfileId,
    ]);
    await testDatabase.database.query(`
      insert into workshop_validation_runs (
        validation_run_id, snapshot_id, ruleset_version, status,
        dispatch_updated_at, claim_token, claim_generation,
        attempt_count, claim_acquired_at, report_envelope, report_hash,
        error_count, warning_count, info_count, submission_candidate_envelope,
        submission_content_hash, submission_payload_bytes,
        created_by_profile_id, created_at, deadline_at, started_at,
        completed_at, updated_at
      ) values (
        $1, $2, 'workshop-v1', 'completed',
        '2026-07-18T01:00:00Z', $3, 1, 1, '2026-07-18T01:00:00Z',
        $4::jsonb, $5, 0, 0, 0, $6::jsonb, $7, $8, $9,
        '2026-07-18T01:00:00Z', '2026-07-18T01:01:00Z',
        '2026-07-18T01:00:00Z', '2026-07-18T01:00:01Z',
        '2026-07-18T01:00:01Z'
      )
    `, [
      validationRunId,
      snapshotId,
      decisionId,
      JSON.stringify({ schemaVersion: 1, data: {} }),
      reportHash,
      JSON.stringify(envelope),
      encoded.contentHash,
      encoded.payloadBytes,
      ownerProfileId,
    ]);
    await testDatabase.database.query(`
      insert into workshop_submissions (
        submission_id, package_record_id, package_id, work_item_id,
        validation_run_id, content_hash, review_queue_summary_envelope,
        version, submitted_by_profile_id
      ) values (
        $1, $2, $3, $4, $5, $6, $7::jsonb, '1.2.3', $8
      )
    `, [
      submissionId,
      packageRecordId,
      packageId,
      sourceWorkItemId,
      validationRunId,
      encoded.contentHash,
      JSON.stringify({
        schemaVersion: 1,
        data: {
          packageId: envelope.data.package.id,
          packageType: envelope.data.package.type,
          version: envelope.data.package.version,
          displayName: envelope.data.package.displayName,
        },
      }),
      ownerProfileId,
    ]);
    await testDatabase.database.query(`
      insert into workshop_review_decisions (
        decision_id, submission_id, package_record_id, outcome,
        reviewer_profile_id, reviewer_effective_role,
        details_envelope, details_hash, audit_event_id
      ) values (
        $1, $2, $3, $4::workshop_review_decision_outcome,
        $5, 'admin', $6::jsonb, $7, $8
      )
    `, [
      decisionId,
      submissionId,
      packageRecordId,
      decisionOutcome,
      reviewerProfileId,
      JSON.stringify(decisionDetails),
      detailsHash,
      auditEventId,
    ]);
    await testDatabase.database.query(`
      insert into workshop_private_image_objects (
        private_object_id, source_upload_intent_id, owner_profile_id,
        package_record_id, environment, state, pathname, blob_url, blob_id,
        sha256, mime_type, normalizer_version, width, height, byte_length,
        blur_data_url, etag, reference_count, mutable_reference_count, quota_released_at
      ) values (
        $1, $2, $3, $4, 'preview', 'active', $5,
        'https://private.example/portrait.webp', $6, $7, 'image/webp',
        'static-lossless-webp-v3', 64, 96, $8, 'data:image/webp;base64,AAAA',
        'portrait-etag', 1, 0, null
      )
    `, [
      privateObjectId,
      sourceUploadIntentId,
      ownerProfileId,
      packageRecordId,
      `packages/${packageRecordId}/drafts/${sourceDraftId}/assets/${privateObjectId}/${objectSha256}.webp`,
      `sha256:${objectSha256}`,
      objectSha256,
      privateByteLength,
    ]);
    await testDatabase.database.query(`
      insert into workshop_submission_private_image_references (
        submission_id, asset_id, private_object_id, blob_id
      ) values ($1, $2, $3, $4)
    `, [
      submissionId,
      privateAssetId.slice('asset_'.length),
      privateObjectId,
      privateBlobId,
    ]);
    await testDatabase.database.query(`
      insert into workshop_unpublished_quota_allocations (
        package_record_id, work_item_id, content_owner_profile_id, content_bytes
      ) values (
        $1, $2, case when $3 = 'mod' then $4::uuid else null end,
        case when $3 = 'mod' then $5::bigint else 0 end
      )
    `, [
      packageRecordId,
      sourceWorkItemId,
      packageType,
      ownerProfileId,
      encoded.payloadBytes,
    ]);
    await testDatabase.database.query(`
      insert into workshop_unpublished_private_image_allocations (
        package_record_id, private_object_id
      ) values ($1, $2)
    `, [
      packageRecordId,
      privateObjectId,
    ]);
  });
  return envelope;
}

function createRevision(
  actor: WorkshopActor = ownerActor,
  ids: Readonly<{ workItemId: string; draftId: string }> = {
    workItemId: nextWorkItemId,
    draftId: nextDraftId,
  },
  expectedSnapshotHash = snapshotHash,
) {
  return testDatabase.execute((database) => database.transaction((transaction) => (
    createDraftFromRejectedSubmission(
      transaction as WorkshopDatabaseTransaction,
      {
        actor,
        submissionId,
        expectedSnapshotHash,
        workItemId: ids.workItemId,
        draftId: ids.draftId,
      },
    )
  )));
}

async function readCreationState() {
  const result = await testDatabase.database.query<{
    work_item_count: number;
    draft_count: number;
    draft_reference_count: number;
    submission_reference_count: number;
    object_reference_count: number;
    object_mutable_reference_count: number;
    quota_released_at: Date | null;
    unpublished_content_bytes: bigint;
    unpublished_private_blob_bytes: bigint;
    content_envelope: unknown | null;
    content_hash: string;
    payload_bytes: bigint;
  }>(`
    select
      (select count(*)::int from workshop_package_version_workflows
        where revised_from_submission_id = $1) as work_item_count,
      (select count(*)::int from workshop_authoring_drafts as draft
        join workshop_package_version_workflows as workflow
          on workflow.work_item_id = draft.work_item_id
        where workflow.revised_from_submission_id = $1) as draft_count,
      (select count(*)::int from workshop_draft_private_image_references as reference
        join workshop_authoring_drafts as draft on draft.draft_id = reference.draft_id
        join workshop_package_version_workflows as workflow
          on workflow.work_item_id = draft.work_item_id
        where workflow.revised_from_submission_id = $1) as draft_reference_count,
      (select count(*)::int from workshop_submission_private_image_references
        where submission_id = $1) as submission_reference_count,
      object.reference_count as object_reference_count,
      object.mutable_reference_count as object_mutable_reference_count,
      object.quota_released_at,
      usage.unpublished_content_bytes,
      usage.unpublished_private_blob_bytes,
      (select draft.content_envelope from workshop_authoring_drafts as draft
        join workshop_package_version_workflows as workflow
          on workflow.work_item_id = draft.work_item_id
        where workflow.revised_from_submission_id = $1) as content_envelope,
      (select draft.content_hash from workshop_authoring_drafts as draft
        join workshop_package_version_workflows as workflow
          on workflow.work_item_id = draft.work_item_id
        where workflow.revised_from_submission_id = $1) as content_hash,
      (select draft.payload_bytes from workshop_authoring_drafts as draft
        join workshop_package_version_workflows as workflow
          on workflow.work_item_id = draft.work_item_id
        where workflow.revised_from_submission_id = $1) as payload_bytes
    from workshop_private_image_objects as object
    join workshop_profile_usage as usage on usage.profile_id = object.owner_profile_id
    where object.private_object_id = $2
  `, [submissionId, privateObjectId], { rowMode: 'object' });
  const row = result.rows[0];
  if (!row) throw new Error('Rejected revision state query returned no row');
  return {
    workItemCount: Number(row.work_item_count),
    draftCount: Number(row.draft_count),
    draftReferenceCount: Number(row.draft_reference_count),
    submissionReferenceCount: Number(row.submission_reference_count),
    objectReferenceCount: Number(row.object_reference_count),
    objectMutableReferenceCount: Number(row.object_mutable_reference_count),
    quotaReleasedAt: row.quota_released_at,
    unpublishedContentBytes: Number(row.unpublished_content_bytes),
    unpublishedPrivateBlobBytes: Number(row.unpublished_private_blob_bytes),
    contentEnvelope: row.content_envelope,
    contentHash: row.content_hash,
    payloadBytes: Number(row.payload_bytes),
  };
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
});

afterEach(async () => {
  await testDatabase.close();
});

describe('rejected submission authoring revision persistence', () => {
  it('retains the single-character authoring mode on a rejected revision draft', async () => {
    await seedRejectedSubmission({ authoringMode: 'single_character' });
    const created = await createRevision();
    if (!created.ok) throw new Error('Expected rejected revision creation');
    const result = await testDatabase.database.query<{ authoring_mode: string }>(`
      select package.authoring_mode
      from workshop_authoring_drafts draft
      join workshop_package_version_workflows workflow on workflow.work_item_id = draft.work_item_id
      join workshop_packages package on package.package_record_id = workflow.package_record_id
      where draft.draft_id = $1
    `, [created.value.draftId]);
    expect(result.rows).toEqual([{ authoring_mode: 'single_character' }]);
  });

  it('clones immutable content and lineage while restoring only private mutable refs', async () => {
    const envelope = await seedRejectedSubmission();

    const created = await createRevision();

    expect(created).toMatchObject({
      ok: true,
      changed: true,
      value: {
        revisedFromSubmissionId: submissionId,
        packageRecordId,
        workItemId: nextWorkItemId,
        draftId: nextDraftId,
        revision: 0,
        createdAt: expect.any(String),
      },
    });
    const state = await readCreationState();
    expect(decodeAuthoringDraftFromStorage(state.contentEnvelope, {
      contentHash: state.contentHash,
      payloadBytes: state.payloadBytes,
    }).data).toEqual(
      projectSubmissionContentToAuthoringDraft(envelope),
    );
    expect(state).toMatchObject({
      workItemCount: 1,
      draftCount: 1,
      draftReferenceCount: 1,
      submissionReferenceCount: 1,
      objectReferenceCount: 2,
      objectMutableReferenceCount: 1,
      quotaReleasedAt: null,
      unpublishedPrivateBlobBytes: privateByteLength,
    });
    expect(state.unpublishedContentBytes).toBeGreaterThan(0);
    const lineage = await testDatabase.database.query<{
      base_release_id: string;
      revised_from_submission_id: string;
      status: string;
      revision: bigint;
      inherited_refs: number;
    }>(`
      select workflow.base_release_id, workflow.revised_from_submission_id,
        workflow.status, draft.revision,
        (select count(*)::int from workshop_draft_private_image_references
          where asset_id = $2) as inherited_refs
      from workshop_package_version_workflows as workflow
      join workshop_authoring_drafts as draft on draft.work_item_id = workflow.work_item_id
      where workflow.work_item_id = $1
    `, [nextWorkItemId, inheritedAssetId.slice('asset_'.length)], { rowMode: 'object' });
    expect(lineage.rows[0]).toEqual({
      base_release_id: baseReleaseId,
      revised_from_submission_id: submissionId,
      status: 'draft',
      revision: 0,
      inherited_refs: 0,
    });
  });

  it('rejects exact submission entry content that overflows the mutable Draft wrapper', async () => {
    const emptyEnvelope = createSubmissionEnvelope('mod');
    const emptyEntry = emptyEnvelope.data.entries[entryId];
    if (!emptyEntry) throw new Error('Expected submission entry fixture');
    const emptyContentBytes = Buffer.byteLength(
      requireCanonicalJson(emptyEntry.content),
      'utf8',
    );
    const entryContent = 'x'.repeat(
      WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES - emptyContentBytes,
    );
    const envelope = await seedRejectedSubmission({ entryContent });
    const exactEntry = envelope.data.entries[entryId];
    if (!exactEntry) throw new Error('Expected exact submission entry');
    expect(Buffer.byteLength(requireCanonicalJson(exactEntry.content), 'utf8')).toBe(
      WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES,
    );
    expect(Buffer.byteLength(requireCanonicalJson(exactEntry), 'utf8')).toBeGreaterThan(
      WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES,
    );

    await expect(createRevision()).resolves.toEqual({
      ok: false,
      code: 'SUBMISSION_DATA_INVALID',
      cause: expect.objectContaining({ code: 'AUTHORING_SECTION_TOO_LARGE' }),
    });
    expect(await readCreationState()).toMatchObject({
      workItemCount: 0,
      draftCount: 0,
      draftReferenceCount: 0,
      submissionReferenceCount: 1,
      objectReferenceCount: 1,
      objectMutableReferenceCount: 0,
      unpublishedPrivateBlobBytes: privateByteLength,
      contentEnvelope: null,
    });
  });

  it('replays the one created revision without double charging refs or quotas', async () => {
    await seedRejectedSubmission();
    const first = await createRevision();
    const replay = await createRevision(ownerActor, {
      workItemId: alternateWorkItemId,
      draftId: alternateDraftId,
    });

    expect(first.ok).toBe(true);
    expect(replay).toMatchObject({
      ok: true,
      changed: false,
      value: first.ok ? first.value : undefined,
    });
    expect(await readCreationState()).toMatchObject({
      workItemCount: 1,
      draftCount: 1,
      draftReferenceCount: 1,
      objectReferenceCount: 2,
      objectMutableReferenceCount: 1,
      unpublishedPrivateBlobBytes: privateByteLength,
    });
  });

  it('converges concurrent creation attempts on the package lock', async () => {
    await seedRejectedSubmission();

    const [first, second] = await Promise.all([
      createRevision(),
      createRevision(ownerActor, {
        workItemId: alternateWorkItemId,
        draftId: alternateDraftId,
      }),
    ]);

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(second.value).toEqual(first.value);
    expect([first.changed, second.changed].sort()).toEqual([false, true]);
    expect(await readCreationState()).toMatchObject({
      workItemCount: 1,
      draftCount: 1,
      draftReferenceCount: 1,
      objectReferenceCount: 2,
      objectMutableReferenceCount: 1,
    });
  });

  it('allows a foreign admin while retaining the MOD owner quota and image refs', async () => {
    await seedRejectedSubmission();

    const ordinaryForeign: WorkshopActor = { ...foreignActor, roles: [] };
    const moderatorForeign: WorkshopActor = { ...foreignActor, roles: ['moderator'] };
    await expect(createRevision(ordinaryForeign)).resolves.toEqual({
      ok: false,
      code: 'REJECTED_REVISION_FORBIDDEN',
    });
    await expect(createRevision(moderatorForeign)).resolves.toEqual({
      ok: false,
      code: 'REJECTED_REVISION_FORBIDDEN',
    });
    await expect(createRevision({ ...foreignActor, status: 'banned' })).resolves.toEqual({
      ok: false,
      code: 'REJECTED_REVISION_FORBIDDEN',
    });
    await expect(createRevision(foreignActor)).resolves.toMatchObject({
      ok: true,
      changed: true,
      value: { revisedFromSubmissionId: submissionId },
    });
    expect(await readCreationState()).toMatchObject({
      workItemCount: 1,
      draftCount: 1,
      draftReferenceCount: 1,
      objectReferenceCount: 2,
      objectMutableReferenceCount: 1,
      unpublishedPrivateBlobBytes: privateByteLength,
    });
    const accounting = await testDatabase.database.query<{
      owner_profile_id: string;
      publisher_id: string;
      workflow_creator: string;
      draft_creator: string;
      draft_updater: string;
      content_owner_profile_id: string;
      allocation_content_bytes: number;
      draft_payload_bytes: number;
      owner_content_bytes: number;
      owner_private_bytes: number;
      admin_content_bytes: number;
      admin_private_bytes: number;
    }>(`
      select package.owner_profile_id, package.publisher_id,
        workflow.created_by_profile_id as workflow_creator,
        draft.created_by_profile_id as draft_creator,
        draft.updated_by_profile_id as draft_updater,
        allocation.content_owner_profile_id,
        allocation.content_bytes::float8 as allocation_content_bytes,
        draft.payload_bytes::float8 as draft_payload_bytes,
        owner_usage.unpublished_content_bytes::float8 as owner_content_bytes,
        owner_usage.unpublished_private_blob_bytes::float8 as owner_private_bytes,
        admin_usage.unpublished_content_bytes::float8 as admin_content_bytes,
        admin_usage.unpublished_private_blob_bytes::float8 as admin_private_bytes
      from workshop_packages package
      join workshop_package_version_workflows workflow
        on workflow.revised_from_submission_id = $1
      join workshop_authoring_drafts draft on draft.work_item_id = workflow.work_item_id
      join workshop_unpublished_quota_allocations allocation
        on allocation.package_record_id = package.package_record_id
      join workshop_profile_usage owner_usage on owner_usage.profile_id = package.owner_profile_id
      join workshop_profile_usage admin_usage on admin_usage.profile_id = $3
      where package.package_record_id = $2
    `, [submissionId, packageRecordId, otherProfileId]);
    expect(accounting.rows).toMatchObject([{
      owner_profile_id: ownerProfileId,
      publisher_id: publisherId,
      workflow_creator: otherProfileId,
      draft_creator: otherProfileId,
      draft_updater: otherProfileId,
      content_owner_profile_id: ownerProfileId,
      owner_private_bytes: privateByteLength,
      admin_content_bytes: 0,
      admin_private_bytes: 0,
    }]);
    const row = accounting.rows[0]!;
    expect(row.owner_content_bytes).toBe(row.allocation_content_bytes);
    expect(row.owner_content_bytes).toBe(row.draft_payload_bytes);
  });

  it('allows only an active admin to create a DLC revision', async () => {
    await seedRejectedSubmission({ packageType: 'dlc' });
    const moderator: WorkshopActor = { ...ownerActor, roles: ['moderator'] };
    const admin: WorkshopActor = { ...ownerActor, roles: ['admin'] };

    await expect(createRevision(moderator)).resolves.toEqual({
      ok: false,
      code: 'REJECTED_REVISION_FORBIDDEN',
    });
    await expect(createRevision(admin)).resolves.toMatchObject({ ok: true });
    expect(await readCreationState()).toMatchObject({
      workItemCount: 1,
      draftCount: 1,
      draftReferenceCount: 1,
      unpublishedPrivateBlobBytes: privateByteLength,
      unpublishedContentBytes: 0,
    });
  });

  it.each([
    {
      failure: 'a stale snapshot',
      decisionOutcome: 'rejected' as const,
      expectedSnapshotHash: '9'.repeat(64),
      code: 'SUBMISSION_SNAPSHOT_CONFLICT',
    },
    {
      failure: 'an approved decision',
      decisionOutcome: 'approved' as const,
      expectedSnapshotHash: snapshotHash,
      code: 'SUBMISSION_NOT_REJECTED',
    },
  ])('fails closed for $failure without writing a revision', async ({ decisionOutcome, expectedSnapshotHash, code }) => {
    await seedRejectedSubmission({ decisionOutcome });
    const before = await readCreationState();
    await expect(createRevision(ownerActor, undefined, expectedSnapshotHash)).resolves.toEqual({
      ok: false, code,
    });
    await expect(readCreationState()).resolves.toEqual(before);
  });

  it('transfers the same rejected work while content and image quota are fully occupied', async () => {
    await seedRejectedSubmission({
      unpublishedContentBytes: WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES,
      privateBlobReservedBytes:
        WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES - privateByteLength,
    });
    await expect(createRevision()).resolves.toMatchObject({
      ok: true,
      changed: true,
    });
    expect(await readCreationState()).toMatchObject({
      workItemCount: 1,
      draftCount: 1,
      draftReferenceCount: 1,
      objectReferenceCount: 2,
      objectMutableReferenceCount: 1,
      unpublishedPrivateBlobBytes: privateByteLength,
    });
  });

  it('contains a downstream database failure in its savepoint and rolls back every write', async () => {
    await seedRejectedSubmission();
    await testDatabase.database.exec(`
      create function workshop_test_reject_revision_reference()
      returns trigger language plpgsql as $$
      begin
        raise exception 'injected rejected revision failure';
      end;
      $$;
      create trigger workshop_test_reject_revision_reference
      before insert on workshop_draft_private_image_references
      for each row execute function workshop_test_reject_revision_reference();
    `);

    await expect(createRevision()).resolves.toEqual({
      ok: false,
      code: 'REJECTED_REVISION_INFRASTRUCTURE_FAILED',
      cause: expect.objectContaining({ cause: expect.objectContaining({ code: 'P0001', message: 'injected rejected revision failure' }) }),
    });
    expect(await readCreationState()).toMatchObject({
      workItemCount: 0,
      draftCount: 0,
      draftReferenceCount: 0,
      submissionReferenceCount: 1,
      objectReferenceCount: 1,
      objectMutableReferenceCount: 0,
      quotaReleasedAt: null,
      unpublishedPrivateBlobBytes: privateByteLength,
    });
  });

  it('rejects poisoned immutable object evidence without creating a mutable ref', async () => {
    await seedRejectedSubmission({ privateObjectSha256: '2'.repeat(64) });

    await expect(createRevision()).resolves.toEqual({
      ok: false,
      code: 'SUBMISSION_DATA_INVALID',
    });
    expect(await readCreationState()).toMatchObject({
      workItemCount: 0,
      draftCount: 0,
      draftReferenceCount: 0,
      objectReferenceCount: 1,
      objectMutableReferenceCount: 0,
    });
  });
});
