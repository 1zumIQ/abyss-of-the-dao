import { createHash } from 'node:crypto';

import {
  WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
} from '@daoyuan/domain/assets';
import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
} from '@daoyuan/domain/normalized-image';
import {
  createBlankAuthoringDraft,
} from '@daoyuan/editor/domain/blank-draft';
import {
  createDraftEntry,
} from '@daoyuan/editor/domain/entry-mutations';
import {
  projectSubmissionContentDataToAuthoringDraft,
} from '@daoyuan/editor/authoring/domain';
import {
  WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES,
} from '@daoyuan/editor/domain/section-size';
import {
  WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  submissionContentCodec,
  submissionContentEnvelopeSchemaV1,
} from '@daoyuan/domain/submission/content';
import { sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { withReplicaFixtureWrites } from '@daoyuan/database/testing/workshop/pglite';
import { shareWorkshopPGliteDatabaseAcrossFile } from '@daoyuan/database/testing/workshop/file-database';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import {
  seedWorkshopAuthoringDraft,
  seedWorkshopPackage,
  seedWorkshopProfileUsage,
  seedWorkshopPublisherProfile,
  seedWorkshopReviewDecision,
  seedWorkshopSubmission,
  seedWorkshopUnpublishedQuotaAllocation,
  seedWorkshopValidationRun,
  seedWorkshopValidationSnapshot,
  seedWorkshopVersionWorkflow,
} from '@daoyuan/database/testing/workshop/fixtures';
import {
  workshopImageUploadIntents,
  workshopPackageAssetIdentities,
  workshopPackageEntryIdentities,
  workshopSubmissionPrivateImageReferences,
} from '@daoyuan/database/workshop/schema';

import * as Effect from 'effect/Effect';
import type { SubmissionRejectionReadModelV1 } from '@daoyuan/review/domain';
import { readReviewSubmissionRejection } from '@daoyuan/review/server/review-access';
import { projectAuthorSubmissionRejectionTransport } from '@daoyuan/review/server/transport';
import { decodeAuthoringDraftFromStorage } from '@daoyuan/editor/drafts/draft-storage';
import { seedPackageRelease, seedPrivateImageObject, seedRows } from './__fixtures__/authoring-seed';
import { createAuthorRejectedRevision, createDraftFromRejectedSubmission } from './rejected-revision';

// These fixtures store no decision evidence a Review read verifies.
vi.mock('@daoyuan/review/server/review-access', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/review/server/review-access')>(),
  readReviewSubmissionRejection: vi.fn(),
}));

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
  // Intents begun before the output-only reservation also hold their source
  // bytes, so each can reserve up to the source and output limits together.
  const intentCount = Math.ceil(
    totalReservedBytes / (WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES + WORKSHOP_RAW_IMAGE_MAX_BYTES),
  );
  const declaredTotal = totalReservedBytes - intentCount * WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES;
  // Each fixture UUID reserves its last two hexadecimal digits for the intent index.
  if (declaredTotal < intentCount || intentCount > 0x100) {
    throw new RangeError('Upload reservation fixture cannot divide into valid intents');
  }
  for (let index = 0; index < intentCount; index += 1) {
    const declaredByteLength = Math.floor(declaredTotal / intentCount)
      + (index < declaredTotal % intentCount ? 1 : 0);
    const reservedBytes = declaredByteLength + WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES;
    const suffix = index.toString(16).padStart(2, '0');
    await seedRows(testDatabase, workshopImageUploadIntents, {
      uploadIntentId: `01890d57-02d8-7cc1-98a1-123456789b${suffix}`,
      clientRequestId: `01890d57-02d8-7cc1-98a1-123456789c${suffix}`,
      ownerProfileId,
      packageRecordId,
      draftId: sourceDraftId,
      environment: 'preview',
      declaredByteLength,
      declaredMediaType: 'image/png',
      reservedBytes,
      privateObjectId: `01890d57-02d8-7cc1-98a1-123456789d${suffix}`,
      uploadDeadlineAt: sql`now() + interval '3 minutes'`,
    });
  }
}

type SeedOptions = Readonly<{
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
  if (!fixtureEntry || fixtureEntry.type !== 'worldbook' || fixtureEntry.operation !== 'add') {
    throw new Error('Validation fixture must contain one Worldbook addition');
  }
  // A shipped v1 submission holds entry-content 1, whose entries state no operation.
  const { operation: ignoredOperation, ...fixtureBody } = fixtureEntry;
  void ignoredOperation;
  const entry = {
    ...fixtureBody,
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
  const canonicalJson = canonicalizeJson(envelope);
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
    for (const [profileId, profilePublisherId, name] of [
      [ownerProfileId, publisherId, 'Owner'],
      [otherProfileId, otherPublisherId, 'Other'],
      [reviewerProfileId, reviewerPublisherId, 'Reviewer'],
    ] as const) {
      await seedWorkshopPublisherProfile(testDatabase, {
        profileId,
        publisherId: profilePublisherId,
        lastKnownUsername: name.toLowerCase(),
        lastKnownDisplayName: name,
      });
    }
    await seedWorkshopProfileUsage(testDatabase, {
      profileId: ownerProfileId,
      unpublishedContentBytes,
      unpublishedPrivateBlobBytes: privateByteLength,
      privateBlobReservedBytes: options.privateBlobReservedBytes ?? 0,
    });
    await seedWorkshopProfileUsage(testDatabase, { profileId: otherProfileId });
    await seedWorkshopProfileUsage(testDatabase, { profileId: reviewerProfileId });
    await seedUploadReservations(options.privateBlobReservedBytes ?? 0);
    await seedWorkshopPackage(testDatabase, {
      packageRecordId,
      slug: 'snow',
      firstPublishedAt: new Date('2026-07-18T00:00:00Z'),
      ...(packageType === 'mod'
        ? { ownerProfileId, publisherId }
        : { type: 'dlc', createdByProfileId: ownerProfileId }),
    });
    await seedPackageRelease(testDatabase, {
      releaseId: baseReleaseId,
      releasePublicationId: '01890d57-02d8-7cc1-98a1-123456789a23',
      buildId: '01890d57-02d8-7cc1-98a1-123456789a24',
      packageRecordId,
      contentHash: encoded.contentHash,
      version: '1.0.0',
      displayName: 'Snow Workshop',
      summary: 'A released Snow package.',
      tags: [...envelope.data.tags],
      manifestHash: '6'.repeat(64),
      signingKeyId: 'preview-key',
      artifactObjectId: '01890d57-02d8-7cc1-98a1-123456789a26',
      publishedAt: new Date('2026-07-18T00:00:00Z'),
    });
    await seedWorkshopVersionWorkflow(testDatabase, {
      workItemId: sourceWorkItemId,
      packageRecordId,
      baseReleaseId,
      status: workItemStatus,
      createdByProfileId: ownerProfileId,
      completedAt: workItemStatus === 'rejected' ? sql`statement_timestamp()` : null,
    });
    if (fillerContentBytes > 0) {
      const fillerPackageRecordId = '01890d57-02d8-7cc1-98a1-123456789a30';
      const fillerWorkItemId = '01890d57-02d8-7cc1-98a1-123456789a31';
      await seedWorkshopPackage(testDatabase, {
        packageRecordId: fillerPackageRecordId,
        slug: 'quota_filler',
        ownerProfileId,
        publisherId,
      });
      await seedWorkshopVersionWorkflow(testDatabase, {
        workItemId: fillerWorkItemId,
        packageRecordId: fillerPackageRecordId,
        createdByProfileId: ownerProfileId,
      });
      await seedWorkshopAuthoringDraft(testDatabase, {
        draftId: '01890d57-02d8-7cc1-98a1-123456789a32',
        workItemId: fillerWorkItemId,
        contentEnvelope: { schemaVersion: 1, data: {} },
        contentHash: '3'.repeat(64),
        payloadBytes: fillerContentBytes,
        createdByProfileId: ownerProfileId,
      });
      await seedWorkshopUnpublishedQuotaAllocation(testDatabase, {
        packageRecordId: fillerPackageRecordId,
        workItemId: fillerWorkItemId,
        contentOwnerProfileId: ownerProfileId,
        contentBytes: fillerContentBytes,
      });
    }
    await seedRows(testDatabase, workshopPackageEntryIdentities, {
      entryId: entryId.slice('entry_'.length), packageRecordId,
    });
    await seedRows(testDatabase, workshopPackageAssetIdentities, [
      { assetId: privateAssetId.slice('asset_'.length), packageRecordId },
      { assetId: inheritedAssetId.slice('asset_'.length), packageRecordId },
    ]);
    await seedWorkshopValidationSnapshot(testDatabase, {
      snapshotId,
      packageRecordId,
      workItemId: sourceWorkItemId,
      draftId: sourceDraftId,
      revision: 7,
      sourceDraftHash: encoded.contentHash,
      snapshotHash,
      contentEnvelope: {
        schemaVersion: 1,
        data: {
          catalogHash: snapshotHash,
          trustedCatalog: { schemaVersion: 1, data: {} },
          assetSources: {},
        },
      },
      payloadBytes: 1,
      createdByProfileId: ownerProfileId,
      createdAt: new Date('2026-07-18T01:00:00Z'),
    });
    await seedWorkshopValidationRun(testDatabase, {
      validationRunId,
      snapshotId,
      rulesetVersion: 'workshop-v1',
      reportEnvelope: { schemaVersion: 1, data: {} },
      reportHash,
      submissionCandidateEnvelope: envelope,
      submissionContentHash: encoded.contentHash,
      submissionPayloadBytes: encoded.payloadBytes,
      createdByProfileId: ownerProfileId,
      createdAt: new Date('2026-07-18T01:00:00Z'),
      deadlineAt: new Date('2026-07-18T01:01:00Z'),
      startedAt: new Date('2026-07-18T01:00:00Z'),
      completedAt: new Date('2026-07-18T01:00:01Z'),
      updatedAt: new Date('2026-07-18T01:00:01Z'),
    });
    await seedWorkshopSubmission(testDatabase, {
      submissionId,
      packageRecordId,
      packageId,
      workItemId: sourceWorkItemId,
      validationRunId,
      contentHash: encoded.contentHash,
      reviewQueueSummaryEnvelope: {
        schemaVersion: 1,
        data: {
          packageId: envelope.data.package.id,
          packageType: envelope.data.package.type,
          version: envelope.data.package.version,
          displayName: envelope.data.package.displayName,
        },
      },
      version: '1.2.3',
      submittedByProfileId: ownerProfileId,
    });
    await seedWorkshopReviewDecision(testDatabase, {
      decisionId,
      submissionId,
      packageRecordId,
      outcome: decisionOutcome,
      reviewerProfileId,
      reviewerEffectiveRole: 'admin',
      detailsEnvelope: decisionDetails,
      detailsHash,
      auditEventId,
    });
    await seedPrivateImageObject(testDatabase, {
      privateObjectId,
      sourceUploadIntentId,
      ownerProfileId,
      packageRecordId,
      pathname: `packages/${packageRecordId}/drafts/${sourceDraftId}/assets/${privateObjectId}/${objectSha256}.webp`,
      blobUrl: 'https://private.example/portrait.webp',
      sha256: objectSha256,
      width: 64,
      height: 96,
      byteLength: privateByteLength,
      etag: 'portrait-etag',
      referenceCount: 1,
      mutableReferenceCount: 0,
      quotaReleasedAt: null,
    });
    await seedRows(testDatabase, workshopSubmissionPrivateImageReferences, {
      submissionId,
      assetId: privateAssetId.slice('asset_'.length),
      privateObjectId,
      blobId: privateBlobId,
    });
    await seedWorkshopUnpublishedQuotaAllocation(testDatabase, {
      packageRecordId,
      workItemId: sourceWorkItemId,
      contentOwnerProfileId: packageType === 'mod' ? ownerProfileId : null,
      contentBytes: packageType === 'mod' ? encoded.payloadBytes : 0,
    });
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

const fileDatabase = shareWorkshopPGliteDatabaseAcrossFile();

beforeEach(async () => {
  testDatabase = await fileDatabase.reset();
});

describe('rejected submission authoring revision persistence', () => {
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
      projectSubmissionContentDataToAuthoringDraft(submissionContentCodec.decode(envelope).data),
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
      canonicalizeJson(emptyEntry.content),
      'utf8',
    );
    const entryContent = 'x'.repeat(
      WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES - emptyContentBytes,
    );
    const envelope = await seedRejectedSubmission({ entryContent });
    const exactEntry = envelope.data.entries[entryId];
    if (!exactEntry) throw new Error('Expected exact submission entry');
    expect(Buffer.byteLength(canonicalizeJson(exactEntry.content), 'utf8')).toBe(
      WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES,
    );
    expect(Buffer.byteLength(canonicalizeJson(exactEntry), 'utf8')).toBeGreaterThan(
      WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES,
    );

    await expect(createRevision()).resolves.toEqual({
      ok: false,
      code: 'SUBMISSION_DATA_INVALID',
      cause: expect.objectContaining({
        reason: 'draft_projection_failed',
        cause: expect.objectContaining({ code: 'AUTHORING_SECTION_TOO_LARGE' }),
      }),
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

  it('refuses recovery when other allocations already fill the current allowance', async () => {
    // A previously admitted submission can survive a reduction in the quota.
    const submission = encodeEnvelope(createSubmissionEnvelope('mod'));
    await seedRejectedSubmission({
      unpublishedContentBytes: WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES + submission.payloadBytes,
    });
    const before = await readCreationState();
    await expect(createRevision()).resolves.toEqual({
      ok: false, code: 'MUTABLE_DRAFT_QUOTA_EXCEEDED',
    });
    // The author command keeps the quota refusal instead of naming it a conflict to retry.
    const rejection = { submissionId, snapshotHash } as SubmissionRejectionReadModelV1;
    vi.mocked(readReviewSubmissionRejection).mockReturnValueOnce(Effect.succeed(rejection));
    const { revisionCasToken } = projectAuthorSubmissionRejectionTransport(rejection);
    await expect(testDatabase.execute((database) => database.transaction((transaction) => createAuthorRejectedRevision(
      ownerActor, transaction as WorkshopDatabaseTransaction, { submissionId, revisionCasToken },
    )))).rejects.toMatchObject({ code: 'MUTABLE_DRAFT_QUOTA_EXCEEDED' });
    expect(await readCreationState()).toEqual(before);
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
      cause: expect.objectContaining({ reason: 'private_image_mismatch' }),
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
