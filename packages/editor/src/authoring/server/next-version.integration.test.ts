import { lowerWorkshopEntryOperations } from '@daoyuan/domain/entry-content';
import { isAddedEntityEntry } from '@daoyuan/editor/domain/entry-operations';
import { createHash } from 'node:crypto';

import { sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES,
} from '@daoyuan/editor/domain/section-size';
import {
  WorkshopAuthoringError,
} from '@daoyuan/editor/domain/contracts';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  packageReleaseAuthoringSnapshotCodec,
} from '@daoyuan/domain/submission/published-authoring-snapshot';
import {
  submissionContentCodec,
  type SubmissionContentData,
} from '@daoyuan/domain/submission/content';
import { activeWorkshopValidationRuleset } from '@daoyuan/rules/submission';
import { createDrizzleWorkshopReviewDecisionStep } from '@daoyuan/review/server/decision-operation';
import { projectReviewMutationToken } from '@daoyuan/review/server/transport';
import {
  createDrizzleWorkshopValidationPersistence,
} from '@daoyuan/validation/server/drizzle-persistence';
import { createWorkshopValidationService } from '@daoyuan/validation/server/service';
import { createStaticWorkshopValidationCatalogPort } from '@daoyuan/validation/testing/static-catalog';
import {
  seedWorkshopPackage,
  seedWorkshopProfileUsage,
  seedWorkshopPublisherProfile,
  seedWorkshopRoleGrant,
} from '@daoyuan/database/testing/workshop/fixtures';
import {
  workshopDraftPrivateImageReferences,
  workshopImageUploadIntents,
  workshopPackageAssetIdentities,
  workshopPackageEntryIdentities,
  workshopPackageReleaseAssets,
  workshopPackageReleaseAuthoringSnapshots,
  workshopReleaseEntryContentReferences,
  workshopReleasePublicationObjects,
  workshopReleasePublications,
} from '@daoyuan/database/workshop/schema';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { withReplicaFixtureWrites } from '@daoyuan/database/testing/workshop/pglite';
import { shareWorkshopPGliteDatabaseAcrossFile } from '@daoyuan/database/testing/workshop/file-database';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';

import { renameWorkshopDraftAsset } from './asset-mutations';
import { readCurrentDraftSource } from './current-draft-source';
import { persistWorkshopDraftMutation } from './drizzle-draft-write';
import { persistNextVersionDraft } from './drizzle-persistence';
import { decodeAuthoringDraftFromStorage } from '@daoyuan/editor/drafts/draft-storage';
import { deleteWorkshopDraftEntry, updateWorkshopDraftBasic } from './section-mutations';
import { createWorkshopNextVersionDraft } from './package-mutations';
import { seedPackageRelease, seedPrivateImageObject, seedRows } from './__fixtures__/authoring-seed';
import { readAuthoringEditorShell } from './editor-query';
import { createDraftFromRejectedSubmission } from './rejected-revision';
import { resetWorkshopDraftToRelease } from './reset-draft';
import { workshopCreationCommandHash } from './creation-command';
import { drizzleDraftAdmission } from '@daoyuan/editor/authoring/server/drizzle-draft-admission';
import { createDymodTestWorldbook, dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';
import { createTestEntryContentStore } from '@daoyuan/domain/submission/testing/validation-fixtures';
import { seedTestEntryContentObjects, type TestEntryContentObject } from '@daoyuan/assets/testing/entry-content-objects';
import {
  parseEntryContentResource,
  materializeReplacement,
  type PatchReference,
  type EntryContentResolver,
} from '@daoyuan/domain/entry-content/resource';
import { prepareWorkshopEntryContentResource } from '@daoyuan/editor/domain/entry-content-resource';
import { runPromise } from '@daoyuan/effect-kit/run';

const ids = {
  owner: '019b1022-8a8e-7a86-96e8-3d458ac38001',
  other: '019b1022-8a8e-7a86-96e8-3d458ac38002',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac38003',
  olderRelease: '019b1022-8a8e-7a86-96e8-3d458ac38004',
  latestRelease: '019b1022-8a8e-7a86-96e8-3d458ac38005',
  olderSubmission: '019b1022-8a8e-7a86-96e8-3d458ac38006',
  latestSubmission: '019b1022-8a8e-7a86-96e8-3d458ac38007',
  entry: '019b1022-8a8e-7a86-96e8-3d458ac38008',
  asset: '019b1022-8a8e-7a86-96e8-3d458ac38009',
  workItem: '019b1022-8a8e-7a86-96e8-3d458ac3800a',
  draft: '019b1022-8a8e-7a86-96e8-3d458ac3800b',
  activeWorkItem: '019b1022-8a8e-7a86-96e8-3d458ac3800c',
  validationSnapshot: '019b1022-8a8e-7a86-96e8-3d458ac3800d',
  validationRun: '019b1022-8a8e-7a86-96e8-3d458ac3800e',
  nextSubmission: '019b1022-8a8e-7a86-96e8-3d458ac38010',
  privateAsset: '019b1022-8a8e-7a86-96e8-3d458ac38011',
  privateObject: '019b1022-8a8e-7a86-96e8-3d458ac38012',
  uploadIntent: '019b1022-8a8e-7a86-96e8-3d458ac38013',
  clientRequest: '019b1022-8a8e-7a86-96e8-3d458ac38014',
  validationWorkflowRun: 'validation:019b1022-8a8e-7a86-96e8-3d458ac38015',
  creationRequest: '019b1022-8a8e-7a86-96e8-3d458ac38016',
  otherCreationRequest: '019b1022-8a8e-7a86-96e8-3d458ac38017',
  reviewer: '019b1022-8a8e-7a86-96e8-3d458ac3801a',
  reviewerRoleGrant: '019b1022-8a8e-7a86-96e8-3d458ac3801b',
  revisionWorkItem: '019b1022-8a8e-7a86-96e8-3d458ac3801c',
  revisionDraft: '019b1022-8a8e-7a86-96e8-3d458ac3801d',
  supersedingWorkItem: '019b1022-8a8e-7a86-96e8-3d458ac3801e',
  supersedingDraft: '019b1022-8a8e-7a86-96e8-3d458ac3801f',
} as const;

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const otherPublisherId = `pub_v1_${'b'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const entryId = `entry_${ids.entry}`;
const assetId = `asset_${ids.asset}`;
const assetSha256 = 'e'.repeat(64);
const assetBlobId = `sha256:${assetSha256}`;
const privateAssetId = `asset_${ids.privateAsset}`;
const privateAssetSha256 = 'd'.repeat(64);
const privateAssetBlobId = `sha256:${privateAssetSha256}`;
const owner: WorkshopActor = {
  profileId: ids.owner,
  publisherId,
  status: 'active',
  roles: [],
};
const other: WorkshopActor = {
  profileId: ids.other,
  publisherId: otherPublisherId,
  status: 'active',
  roles: [],
};
const foreignAdmin: WorkshopActor = { ...other, roles: ['admin'] };
const reviewer: WorkshopActor = {
  profileId: ids.reviewer,
  publisherId: `pub_v1_${'c'.repeat(32)}`,
  status: 'active',
  roles: ['moderator'],
};

function nextVersionCommand(clientRequestId: string = ids.creationRequest) {
  return {
    schemaVersion: 1 as const,
    data: { clientRequestId, packageRecordId: ids.packageRecord },
  };
}

function nextVersionRecord(
  actor: WorkshopActor,
  workItemId: string,
  clientRequestId: string = ids.creationRequest,
) {
  return {
    actor,
    packageRecordId: ids.packageRecord,
    clientRequestId,
    creationCommandHash: workshopCreationCommandHash({
      kind: 'next_version',
      packageRecordId: ids.packageRecord,
    }),
    workItemId,
    draftId: ids.draft,
  };
}

type SeededRelease = Readonly<{
  releaseId: string;
  submissionId: string;
  version: string;
  snapshotEnvelope: unknown;
  snapshotHash: string;
  sourceContentHash: string;
}>;

let testDatabase: WorkshopPGliteTestDatabase;
let database: WorkshopPGliteTestDatabase['database'];

function sha256(value: unknown): string {
  return createHash('sha256').update(requireCanonicalJson(value), 'utf8').digest('hex');
}

/**
 * The inherited entry. Regex/script entries inherit resource references,
 * which the resource lifecycle tests cover; this fixture exercises Draft,
 * asset and size inheritance with an inline Worldbook body.
 */
function createInheritedEntryContent(
  text = 'snowfall',
): Extract<SubmissionContentData['entries'][string], { type: 'worldbook'; operation: 'add' }>['content'] {
  return {
    displayName: 'Normalize snow',
    worldbook: { ...createDymodTestWorldbook(), content: text },
    images: [],
  };
}

type InheritedRegexResource = TestEntryContentObject & Partial<Pick<PatchReference, 'target'>>;

const regexEntryId = 'entry_019b1022-8a8e-7a86-96e8-3d458ac38018';
const regexResource = Object.freeze({
  source: {
    privateObjectId: '019b1022-8a8e-7a86-96e8-3d458ac38019',
    blobId: `sha256:${'f'.repeat(64)}`,
    byteLength: 321,
  },
  sha256: 'f'.repeat(64),
  resource: { type: 'regex', contentVersion: 3 },
});

function createRelease(
  releaseId: string,
  submissionId: string,
  version: string,
  includeAsset: boolean,
  replaceString = 'snowfall',
  regex?: InheritedRegexResource,
): SeededRelease {
  const content = submissionContentCodec.encode({
    contentVersion: dymodTestContentVersion,
    openingPresets: {},
    package: {
      type: 'mod',
      id: packageId,
      name: `${publisherId}.snow`,
      version,
      displayName: 'Snow Workshop',
      publisherId,
    },
    summary: `Release ${version}`,
    tags: ['story'],
    dependencies: { 'daoyuan.core': '^5.2.0' },
    conflicts: {},
    entries: {
      [entryId]: {
        type: 'worldbook',
        operation: 'add',
        content: createInheritedEntryContent(replaceString),
      },
      ...(regex === undefined ? {} : {
        [regexEntryId]: {
          type: 'regex' as const,
          ...(regex.target ? { operation: 'replace' as const, target: regex.target } : {
            operation: 'add' as const, name: 'Trim snow', enabled: true,
            localId: '123e4567-e89b-42d3-a456-426614174000',
          }),
          source: { ...regex.source, kind: 'inherited_release' as const, releaseId },
        },
      }),
    },
    ordering: {
      openingPresetOrder: [],
      worldbookOrder: [entryId],
      regexOrder: regex && !regex.target ? [regexEntryId] : [],
      styleOrder: includeAsset ? ['assets/theme.css'] : [],
      scriptOrder: [],
    },
    readme: includeAsset ? '![Snow](./assets/snow.webp)\n' : null,
    styles: includeAsset
      ? { 'assets/theme.css': '.snow { background: url("./snow.webp"); }\n' }
      : {},
    assets: includeAsset
      ? {
          [assetId]: {
            label: 'Snow portrait',
            path: 'assets/snow.webp',
            blobId: assetBlobId,
            source: {
              kind: 'inherited_release',
              environment: 'preview',
              releaseId,
              assetId,
              normalizerVersion: 'static-lossless-webp-v3',
              blobId: assetBlobId,
              sha256: assetSha256,
              mimeType: 'image/webp',
              width: 640,
              height: 960,
              byteLength: 12_345,
              blurDataURL: 'data:image/webp;base64,AAAA',
            },
          },
        }
      : {},
  });
  const sourceContentHash = sha256(content);
  const snapshotEnvelope = packageReleaseAuthoringSnapshotCodec.encode({
    releaseId,
    packageRecordId: ids.packageRecord,
    packageId,
    version,
    sourceSubmissionId: submissionId,
    sourceContentHash,
    environment: 'preview',
    content,
  });
  return {
    releaseId,
    submissionId,
    version,
    snapshotEnvelope,
    snapshotHash: sha256(snapshotEnvelope),
    sourceContentHash,
  };
}

async function seedRelease(release: SeededRelease, includeAsset: boolean): Promise<void> {
  const suffix = release.releaseId.slice(-2);
  const hash = (character: string) => character.repeat(64);
  const releasePublicationId = `019b1022-8a8e-7a86-96e8-3d458ac381${suffix}`;
  const publishedAt = new Date(release.version === '10.0.0'
    ? '2026-07-19T00:00:00Z'
    : '2026-07-20T00:00:00Z');
  await seedRows(testDatabase, workshopReleasePublications, {
    releasePublicationId,
    approvalDecisionId: `019b1022-8a8e-7a86-96e8-3d458ac389${suffix}`,
    submissionId: release.submissionId,
    packageRecordId: ids.packageRecord,
    version: release.version,
    plannedReleaseId: release.releaseId,
    status: 'succeeded',
    inputEnvelope: {},
    inputHash: hash('4'),
    objectPlanCount: includeAsset ? 2 : 1,
    objectPlanHash: hash('5'),
    objectPlanSealedAt: publishedAt,
    createdAt: publishedAt,
    updatedAt: publishedAt,
  });
  await seedPackageRelease(testDatabase, {
    releaseId: release.releaseId,
    releasePublicationId,
    buildId: `019b1022-8a8e-7a86-96e8-3d458ac382${suffix}`,
    packageRecordId: ids.packageRecord,
    contentHash: release.sourceContentHash,
    version: release.version,
    displayName: 'Snow Workshop',
    summary: `Release ${release.version}`,
    tags: ['story'],
    manifestHash: hash('7'),
    signingKeyId: 'preview-key',
    artifactObjectId: `019b1022-8a8e-7a86-96e8-3d458ac387${suffix}`,
    publishedAt,
  });
  await seedRows(testDatabase, workshopPackageReleaseAuthoringSnapshots, {
    releaseId: release.releaseId,
    sourceSubmissionId: release.submissionId,
    sourceContentHash: release.sourceContentHash,
    snapshotEnvelope: release.snapshotEnvelope,
    snapshotHash: release.snapshotHash,
  });
  if (includeAsset) {
    const objectId = '019b1022-8a8e-7a86-96e8-3d458ac38805';
    await seedRows(testDatabase, workshopReleasePublicationObjects, {
      objectId,
      releasePublicationId,
      ordinal: 1,
      buildPlanHash: hash('4'),
      objectInventoryHash: hash('5'),
      packageRecordId: ids.packageRecord,
      version: release.version,
      kind: 'asset',
      assetId: ids.asset,
      environment: 'preview',
      store: 'public',
      storeIdentity: 'workshop-preview-blob-public',
      publicOrigin: 'https://public.example',
      pathname: `packages/${ids.packageRecord}/releases/${release.version}/assets/${assetSha256}.webp`,
      blobId: assetBlobId,
      sha256: assetSha256,
      byteLength: 12_345,
      normalizerVersion: 'static-lossless-webp-v3',
      mimeType: 'image/webp',
      width: 640,
      height: 960,
      blurDataUrl: 'data:image/webp;base64,AAAA',
      status: 'verified',
      url: 'https://public.example/snow.webp',
      downloadUrl: 'https://public.example/snow.webp?download=1',
      etag: 'snow-etag',
      contentType: 'image/webp',
      updatedByAttemptId: `019b1022-8a8e-7a86-96e8-3d458ac386${suffix}`,
      createdAt: publishedAt,
      writtenAt: publishedAt,
      verifiedAt: publishedAt,
      updatedAt: publishedAt,
    });
    await seedRows(testDatabase, workshopPackageReleaseAssets, {
      releaseId: release.releaseId,
      packageRecordId: ids.packageRecord,
      assetId: ids.asset,
      objectId,
      label: 'Snow portrait',
      virtualPath: 'assets/snow.webp',
    });
  }
}

function seedPublisher(profileId: string, profilePublisherId: string, name: string) {
  return seedWorkshopPublisherProfile(testDatabase, {
    profileId,
    publisherId: profilePublisherId,
    lastKnownUsername: name.toLowerCase(),
    lastKnownDisplayName: name,
  });
}

async function seedPublishedPackage(): Promise<void> {
  const older = createRelease(ids.olderRelease, ids.olderSubmission, '2.0.0', false);
  const latest = createRelease(ids.latestRelease, ids.latestSubmission, '10.0.0', true);
  await withReplicaFixtureWrites(database, async () => {
    for (const [profileId, profilePublisherId, name] of [
      [ids.owner, publisherId, 'Owner'],
      [ids.other, otherPublisherId, 'Other'],
    ] as const) {
      await seedPublisher(profileId, profilePublisherId, name);
      await seedWorkshopProfileUsage(testDatabase, { profileId });
    }
    await seedWorkshopPackage(testDatabase, {
      packageRecordId: ids.packageRecord,
      slug: 'snow',
      ownerProfileId: ids.owner,
      publisherId,
      firstPublishedAt: new Date('2026-07-18T00:00:00Z'),
    });
    await seedRows(testDatabase, workshopPackageEntryIdentities, {
      entryId: ids.entry, packageRecordId: ids.packageRecord,
    });
    await seedRows(testDatabase, workshopPackageAssetIdentities, {
      assetId: ids.asset, packageRecordId: ids.packageRecord,
    });
    await seedRelease(older, false);
    await seedRelease(latest, true);
  });
}

async function seedActivePrivateImage(): Promise<void> {
  await withReplicaFixtureWrites(database, async () => {
    await database.query(`
      update workshop_profile_usage
      set unpublished_private_blob_bytes = unpublished_private_blob_bytes + 4096
      where profile_id = $1
    `, [ids.owner]);
    await seedRows(testDatabase, workshopImageUploadIntents, {
      uploadIntentId: ids.uploadIntent,
      clientRequestId: ids.clientRequest,
      ownerProfileId: ids.owner,
      packageRecordId: ids.packageRecord,
      draftId: ids.draft,
      environment: 'preview',
      state: 'ready',
      declaredByteLength: 4096,
      declaredMediaType: 'image/png',
      reservedBytes: 0,
      privateObjectId: ids.privateObject,
      uploadDeadlineAt: sql`statement_timestamp() + interval '3 minutes'`,
      quotaReleasedAt: sql`statement_timestamp()`,
      readyAt: sql`statement_timestamp()`,
      createdAt: sql`statement_timestamp()`,
      updatedAt: sql`statement_timestamp()`,
    });
    await seedPrivateImageObject(testDatabase, {
      privateObjectId: ids.privateObject,
      sourceUploadIntentId: ids.uploadIntent,
      ownerProfileId: ids.owner,
      packageRecordId: ids.packageRecord,
      pathname: `packages/${ids.packageRecord}/drafts/${ids.draft}/assets/${ids.privateObject}/${privateAssetSha256}.webp`,
      blobUrl: 'https://private.example/mixed.webp',
      sha256: privateAssetSha256,
      width: 128,
      height: 128,
      byteLength: 4096,
      unreferencedAt: sql`statement_timestamp()`,
    });
  });
}

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((workshopDatabase) => workshopDatabase.transaction(operation));
}

async function readCurrentDraft(draftId: string) {
  const source = await inTransaction((transaction) => (
    runPromise(readCurrentDraftSource(transaction, draftId))
  ));
  if (!source) throw new Error('Expected the current next-version Draft source');
  return source;
}

function createNextVersion(
  actor: WorkshopActor = owner,
  generated: readonly [workItemId: string, draftId: string] = [ids.workItem, ids.draft],
  clientRequestId: string = ids.creationRequest,
) {
  const generatedIds = generated[Symbol.iterator]();
  return inTransaction((transaction) => createWorkshopNextVersionDraft(
    actor,
    transaction,
    nextVersionCommand(clientRequestId),
    () => generatedIds.next().value!,
  ));
}

/** Saves the next-version Draft's revision 0 as version 10.0.1. */
async function saveNextPatchVersion() {
  const { draft } = await readCurrentDraft(ids.draft);
  return inTransaction((transaction) => updateWorkshopDraftBasic(owner, transaction, {
    schemaVersion: 1,
    data: {
      draftId: ids.draft,
      expectedRevision: 0,
      version: '10.0.1',
      displayName: draft.displayName,
      summary: draft.summary,
      tags: draft.tags,
    },
  }));
}

function createTestValidationCatalog() {
  return createStaticWorkshopValidationCatalogPort<
    WorkshopDatabaseTransaction
  >({
    cardManifests: [{
      coreVersion: '5.2.0',
      cardManifestHash: `sha256:${'c'.repeat(64)}`,
      components: [{
        id: 'daoyuan.core',
        required: true,
        dependencies: {},
        conflicts: {},
        entries: [],
      }],
    }],
    packages: [],
  });
}

function createTestValidationService(
  blobEnvironment: 'preview' | 'production' = 'preview',
  entryContent?: EntryContentResolver,
) {
  const catalog = createTestValidationCatalog();
  const generatedIds = [
    ids.validationSnapshot,
    ids.validationRun,
    ids.nextSubmission,
  ][Symbol.iterator]();
  return createWorkshopValidationService({
    // Most inherited fixtures hold no Regex/script references.
    createEntryContentResolver: () => entryContent ?? {
      read: () => Promise.reject(new Error('The next-version fixture has no entry content')),
    },
    persistence: createDrizzleWorkshopValidationPersistence({
      blobEnvironment,
      drafts: drizzleDraftAdmission,
    }),
    catalog,
    registry: activeWorkshopValidationRuleset,
    runTransaction: inTransaction,
    generateId: () => generatedIds.next().value!,
  });
}

const fileDatabase = shareWorkshopPGliteDatabaseAcrossFile();

beforeEach(async () => {
  testDatabase = await fileDatabase.reset();
  database = testDatabase.database;
  await seedPublishedPackage();
});

describe('Workshop next-version Draft persistence', () => {
  it('clones the highest SemVer release with stable IDs and inherited public assets', async () => {
    await expect(createNextVersion()).resolves.toEqual({
      packageRecordId: ids.packageRecord,
      packageId,
      workItemId: ids.workItem,
      draftId: ids.draft,
      revision: 0,
      baseReleaseId: ids.latestRelease,
      baseVersion: '10.0.0',
    });

    const workflow = await database.query<{
      base_release_id: string;
      content_envelope: unknown;
      content_hash: string;
      payload_bytes: bigint;
      unpublished_content_bytes: bigint;
      unpublished_private_blob_bytes: bigint;
      private_blob_reserved_bytes: bigint;
    }>(`
      select workflow.base_release_id, draft.content_envelope, draft.content_hash,
        draft.payload_bytes,
        usage.unpublished_content_bytes, usage.unpublished_private_blob_bytes, usage.private_blob_reserved_bytes
      from workshop_package_version_workflows workflow
      join workshop_authoring_drafts draft on draft.work_item_id = workflow.work_item_id
      join workshop_profile_usage usage on usage.profile_id = $2
      where workflow.work_item_id = $1
    `, [ids.workItem, ids.owner], { rowMode: 'object' });
    const row = workflow.rows[0];
    if (!row) throw new Error('Expected next-version Draft row');
    const draft = decodeAuthoringDraftFromStorage(row.content_envelope, {
      contentHash: row.content_hash,
      payloadBytes: Number(row.payload_bytes),
    }).data;
    expect(row.base_release_id).toBe(ids.latestRelease);
    expect(draft).toMatchObject({
      version: '10.0.0',
      summary: 'Release 10.0.0',
      ordering: { worldbookOrder: [entryId], styleOrder: ['assets/theme.css'] },
      entries: { [entryId]: { type: 'worldbook', operation: 'add' } },
      assets: {
        [assetId]: {
          label: 'Snow portrait',
          path: 'assets/snow.webp',
          blobId: assetBlobId,
          source: {
            kind: 'inherited_release',
            releaseId: ids.latestRelease,
            assetId,
            blobId: assetBlobId,
          },
        },
      },
    });
    expect(Number(row.unpublished_content_bytes)).toBe(Number(row.payload_bytes));
    expect(Number(row.unpublished_private_blob_bytes)).toBe(0);
    expect(Number(row.private_blob_reserved_bytes)).toBe(0);
    await expect(database.query(
      'select 1 from workshop_draft_private_image_references where draft_id = $1',
      [ids.draft],
    )).resolves.toMatchObject({ rows: [] });
    await expect(database.query(
      'select 1 from workshop_private_image_objects where package_record_id = $1',
      [ids.packageRecord],
    )).resolves.toMatchObject({ rows: [] });
  });

  async function seedReleasedRegex(resource: InheritedRegexResource) {
    const latest = createRelease(ids.latestRelease, ids.latestSubmission, '10.0.0', true, 'snowfall', resource);
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_package_release_authoring_snapshots
        set snapshot_envelope = $2::jsonb, snapshot_hash = $3, source_content_hash = $4
        where release_id = $1
      `, [ids.latestRelease, JSON.stringify(latest.snapshotEnvelope), latest.snapshotHash, latest.sourceContentHash]);
      await database.query(
        'update workshop_package_releases set content_hash = $2 where release_id = $1',
        [ids.latestRelease, latest.sourceContentHash],
      );
      await seedRows(testDatabase, workshopPackageEntryIdentities, {
        entryId: regexEntryId.slice('entry_'.length), packageRecordId: ids.packageRecord,
      });
    });
    await seedTestEntryContentObjects(database, {
      profileId: ids.owner,
      packageRecordId: ids.packageRecord,
      draftId: ids.draft,
      attachedEntryId: regexEntryId,
      objects: [resource],
    });
    await withReplicaFixtureWrites(database, async () => {
      // The release's own binding, as finalization records it through the counting trigger.
      await seedRows(testDatabase, workshopReleaseEntryContentReferences, {
        releaseId: ids.latestRelease,
        entryId: regexEntryId.slice('entry_'.length),
        packageRecordId: ids.packageRecord,
        privateObjectId: resource.source.privateObjectId,
        blobId: resource.source.blobId,
        resourceKind: 'regex_entry',
      });
      await database.query(`
        update workshop_private_image_objects set reference_count = 1, unreferenced_at = null
        where private_object_id = $1
      `, [resource.source.privateObjectId]);
    });
  }

  it('keeps a released patch readable after removing it from the next Draft', async () => {
    const store = createTestEntryContentStore();
    const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.slot' };
    const patch = [{ op: 'replace' as const, path: '/replaceString', value: 'snow' }];
    const source = store.store({ type: 'regex', contentVersion: 4, patch });
    await seedReleasedRegex({ ...store.objects()[0]!, target });
    await createNextVersion();
    const { draft, revision } = await readCurrentDraft(ids.draft);
    const entry = draft.entries[regexEntryId];
    if (entry?.type !== 'regex' || entry.operation !== 'replace') throw new Error('Expected an inherited patch');
    expect(entry.source).toEqual({ ...source, kind: 'inherited_release', releaseId: ids.latestRelease });
    await inTransaction(tx => runPromise(deleteWorkshopDraftEntry(owner, tx, {
      schemaVersion: 1, data: { draftId: ids.draft, entryId: regexEntryId, expectedRevision: revision },
    })));
    expect((await database.query(`
      select reference_count, mutable_reference_count, state from workshop_private_image_objects
      where private_object_id = $1
    `, [source.privateObjectId])).rows).toEqual([{ reference_count: 1, mutable_reference_count: 0, state: 'active' }]);
    expect(materializeReplacement(entry, await store.resolver.read(entry.source))).toMatchObject({ target, patch });
  });

  it('inherits Regex resource references without fetching, copying or uploading content', async () => {
    await seedReleasedRegex(regexResource);
    const usageBefore = await database.query<{ unpublished_private_blob_bytes: number }>(
      'select unpublished_private_blob_bytes from workshop_profile_usage where profile_id = $1',
      [ids.owner],
    );

    await createNextVersion();

    const { draft } = await readCurrentDraft(ids.draft);
    expect(draft.entries[regexEntryId]).toEqual({
      type: 'regex',
      operation: 'add',
      name: 'Trim snow',
      enabled: true,
      localId: '123e4567-e89b-42d3-a456-426614174000',
      source: { kind: 'inherited_release', releaseId: ids.latestRelease, ...regexResource.source },
    });
    await expect(database.query(`
      select reference.private_object_id, object.reference_count, object.mutable_reference_count
      from workshop_draft_entry_content_references reference
      join workshop_private_image_objects object using (private_object_id)
      where reference.draft_id = $1
    `, [ids.draft])).resolves.toMatchObject({
      rows: [{
        private_object_id: regexResource.source.privateObjectId,
        reference_count: 2,
        mutable_reference_count: 1,
      }],
    });
    await expect(database.query(
      "select count(*)::int as count from workshop_private_image_objects where resource_kind <> 'image'",
    )).resolves.toMatchObject({ rows: [{ count: 1 }] });
    await expect(database.query(
      'select unpublished_private_blob_bytes from workshop_profile_usage where profile_id = $1',
      [ids.owner],
    )).resolves.toMatchObject({ rows: usageBefore.rows });

    // Validation and submission retain the same object through their own frozen references.
    const prepared = await prepareWorkshopEntryContentResource({
      resourceKind: 'regex',
      bytes: new TextEncoder().encode(JSON.stringify({
        id: '123e4567-e89b-42d3-a456-426614174000', scriptName: 'Imported', findRegex: 'snow',
        replaceString: 'rain', trimStrings: [], placement: [2], disabled: false, markdownOnly: false,
        promptOnly: false, runOnEdit: false, substituteRegex: 0, minDepth: null, maxDepth: null,
      })),
      scriptAuthoringEnabled: false,
    });
    const resource = parseEntryContentResource(
      'regex',
      JSON.parse(new TextDecoder().decode(prepared.canonicalBytes)),
    );
    const reads: string[] = [];
    await saveNextPatchVersion();
    const validation = createTestValidationService('preview', {
      read: async (source) => {
        reads.push(source.privateObjectId);
        return resource;
      },
    });
    const run = await inTransaction((transaction) => validation.prepareValidationRun(owner, transaction, {
      schemaVersion: 1,
      data: { draftId: ids.draft, expectedRevision: 1 },
    }));
    await expect(validation.executeValidationAttempt(run.validationRunId, ids.validationWorkflowRun))
      .resolves.toMatchObject({ kind: 'settled', run: { status: 'completed' } });
    await expect(inTransaction((transaction) => validation.promoteValidatedSubmission(owner, transaction, {
      schemaVersion: 1,
      data: { draftId: ids.draft, expectedRevision: 1 },
    }))).resolves.toMatchObject({ outcome: { outcome: 'submitted' } });
    expect(new Set(reads)).toEqual(new Set([regexResource.source.privateObjectId]));
    await expect(database.query(`
      select reference_count, mutable_reference_count from workshop_private_image_objects
      where private_object_id = $1
    `, [regexResource.source.privateObjectId])).resolves.toMatchObject({
      rows: [{ reference_count: 4, mutable_reference_count: 1 }],
    });

    // Frozen owners keep their bindings until the owner itself is pruned.
    for (const table of [
      'workshop_validation_snapshot_entry_content_references',
      'workshop_submission_entry_content_references',
      'workshop_release_entry_content_references',
    ]) {
      await expect(database.query(`delete from ${table}`)).rejects.toThrow('retained with their owner');
      await expect(database.query(`update ${table} set blob_id = blob_id`)).rejects.toThrow('immutable');
    }
  });

  it('advances Draft time beyond the locked persisted timestamp', async () => {
    await createNextVersion();

    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_authoring_drafts
        set updated_at = statement_timestamp() + interval '1 minute'
        where draft_id = $1
      `, [ids.draft]);
    });
    const before = await database.query<{ updated_at: Date }>(`
      select updated_at
      from workshop_authoring_drafts
      where draft_id = $1
    `, [ids.draft], { rowMode: 'object' });

    await expect(saveNextPatchVersion()).resolves.toMatchObject({ revision: 1, changed: true });

    const after = await database.query<{ updated_at: Date }>(`
      select updated_at
      from workshop_authoring_drafts
      where draft_id = $1
    `, [ids.draft], { rowMode: 'object' });
    expect(after.rows[0]!.updated_at.getTime())
      .toBeGreaterThan(before.rows[0]!.updated_at.getTime());
  });

  it('validates and submits the inherited next version without private Blob references', async () => {
    await createNextVersion();
    const loaded = await readCurrentDraft(ids.draft);
    await expect(saveNextPatchVersion()).resolves.toMatchObject({ revision: 1, changed: true });
    await expect(inTransaction((transaction) => renameWorkshopDraftAsset(
      owner,
      transaction,
      {
        schemaVersion: 1,
        data: {
          draftId: ids.draft,
          assetId,
          expectedRevision: 1,
          path: 'assets/renamed.webp',
        },
      },
      {
        sourcePath: 'assets/snow.webp',
        entryContents: Object.fromEntries(
          Object.entries(loaded.draft.entries).flatMap(([entryId, entry]) => (
            isAddedEntityEntry(entry) ? [[entryId, entry.content.worldbook.content]] : []
          )),
        ),
        readme: '![Snow](./assets/renamed.webp)\n',
        styles: {
          'assets/theme.css': '.snow { background: url("./renamed.webp"); }\n',
        },
      },
    ))).resolves.toMatchObject({
      revision: 2,
      changed: true,
      path: 'assets/renamed.webp',
    });

    const validation = createTestValidationService();
    const prepared = await inTransaction((transaction) => (
      validation.prepareValidationRun(owner, transaction, {
        schemaVersion: 1,
        data: { draftId: ids.draft, expectedRevision: 2 },
      })
    ));
    expect(prepared).toMatchObject({
      validationRunId: ids.validationRun,
      created: true,
      run: { status: 'queued' },
    });
    await expect(validation.executeValidationAttempt(
      prepared.validationRunId, ids.validationWorkflowRun,
    )).resolves.toMatchObject({
      kind: 'settled',
      run: { status: 'completed' },
    });
    await expect(inTransaction((transaction) => (
      validation.promoteValidatedSubmission(owner, transaction, {
        schemaVersion: 1,
        data: { draftId: ids.draft, expectedRevision: 2 },
      })
    ))).resolves.toMatchObject({
      outcome: {
        outcome: 'submitted',
        submission: {
          submissionId: ids.nextSubmission,
          version: '10.0.1',
          workItemStatus: 'awaiting_review',
        },
      },
    });

    const state = await database.query<{
      base_release_id: string;
      inherited_release_id: string;
      inherited_asset_id: string;
      submitted_asset_path: string;
      private_snapshot_sources: number;
      private_submission_sources: number;
    }>(`
      select
        snapshot.content_envelope #>> '{data,baseRelease,releaseId}' as base_release_id,
        snapshot.content_envelope #>> '{data,assetSources,${assetId},releaseId}'
          as inherited_release_id,
        snapshot.content_envelope #>> '{data,assetSources,${assetId},assetId}'
          as inherited_asset_id,
        submission.submission_candidate_envelope #>> '{data,assets,${assetId},path}'
          as submitted_asset_path,
        (select count(*)::int from workshop_validation_snapshot_private_image_sources)
          as private_snapshot_sources,
        (select count(*)::int from workshop_submission_private_image_references)
          as private_submission_sources
      from workshop_validation_snapshots snapshot
      join workshop_submission_lineage submission
        on submission.snapshot_id = snapshot.snapshot_id
      where snapshot.snapshot_id = $1
    `, [ids.validationSnapshot], { rowMode: 'object' });
    expect(state.rows).toEqual([{
      base_release_id: ids.latestRelease,
      inherited_release_id: ids.latestRelease,
      inherited_asset_id: assetId,
      submitted_asset_path: 'assets/renamed.webp',
      private_snapshot_sources: 0,
      private_submission_sources: 0,
    }]);
  });

  it('validates and submits mixed inherited and private next-version assets', async () => {
    await createNextVersion(foreignAdmin);
    await seedActivePrivateImage();
    const mixedDraft = await inTransaction(async (transaction) => {
      const mutation = await runPromise(persistWorkshopDraftMutation(transaction, {
        actor: foreignAdmin,
        draftId: ids.draft,
        expectedRevision: 0,
        reduce: (currentDraft) => ({
          draft: {
            ...currentDraft,
            version: '10.0.1',
            readme: `${currentDraft.readme ?? ''}\n![Private](./assets/mixed.webp)\n`,
            assets: {
              ...currentDraft.assets,
              [privateAssetId]: {
                label: 'Private addition',
                path: 'assets/mixed.webp',
                blobId: privateAssetBlobId,
                source: {
                  kind: 'draft_private',
                  privateObjectId: ids.privateObject,
                  blobId: privateAssetBlobId,
                },
              },
            },
          },
          changedSlices: [
            { kind: 'basic', itemKey: '' },
            { kind: 'readme', itemKey: '' },
            { kind: 'assets', itemKey: '' },
          ],
          identityDelta: {
            createdEntryIds: [],
            deletedEntryIds: [],
            createdAssetIds: [privateAssetId],
            deletedAssetIds: [],
          },
          result: null,
        }),
      }));
      if (!mutation.ok) throw new Error(`Mixed Draft mutation failed: ${mutation.code}`);
      await transaction.insert(workshopDraftPrivateImageReferences).values({
        draftId: ids.draft,
        assetId: ids.privateAsset,
        privateObjectId: ids.privateObject,
        packageRecordId: ids.packageRecord,
      });
      return mutation.value.savedDraft;
    });
    expect(mixedDraft).toMatchObject({ revision: 1, changed: true });

    const validation = createTestValidationService();
    const prepared = await inTransaction((transaction) => (
      validation.prepareValidationRun(foreignAdmin, transaction, {
        schemaVersion: 1,
        data: { draftId: ids.draft, expectedRevision: 1 },
      })
    ));
    await expect(validation.executeValidationAttempt(
      prepared.validationRunId, ids.validationWorkflowRun,
    )).resolves.toMatchObject({
      kind: 'settled',
      run: { status: 'completed' },
    });
    await expect(inTransaction((transaction) => (
      validation.promoteValidatedSubmission(foreignAdmin, transaction, {
        schemaVersion: 1,
        data: { draftId: ids.draft, expectedRevision: 1 },
      })
    ))).resolves.toMatchObject({
      outcome: {
        outcome: 'submitted',
        submission: { version: '10.0.1', workItemStatus: 'awaiting_review' },
      },
    });

    const state = await database.query<{
      inherited_assets: number;
      private_assets: number;
      private_snapshot_sources: number;
      private_submission_sources: number;
    }>(`
      select
        count(*) filter (
          where asset.value #>> '{source,kind}' = 'inherited_release'
        )::int as inherited_assets,
        count(*) filter (
          where asset.value #>> '{source,kind}' = 'draft_private'
        )::int as private_assets,
        (select count(*)::int from workshop_validation_snapshot_private_image_sources)
          as private_snapshot_sources,
        (select count(*)::int from workshop_submission_private_image_references)
          as private_submission_sources
      from workshop_submission_lineage submission,
        lateral jsonb_each(
          submission.submission_candidate_envelope #> '{data,assets}'
        ) asset
      where submission.submission_id = $1
    `, [ids.nextSubmission], { rowMode: 'object' });
    expect(state.rows).toEqual([{
      inherited_assets: 1,
      private_assets: 1,
      private_snapshot_sources: 1,
      private_submission_sources: 1,
    }]);
    const accounting = await database.query<{
      owner_profile_id: string;
      publisher_id: string;
      workflow_creator: string;
      draft_creator: string;
      snapshot_creator: string;
      run_creator: string;
      submitted_by_profile_id: string;
      content_owner_profile_id: string;
      allocation_content_bytes: number;
      submission_payload_bytes: number;
      owner_content_bytes: number;
      owner_private_bytes: number;
      admin_content_bytes: number;
      admin_private_bytes: number;
    }>(`
      select package.owner_profile_id, package.publisher_id,
        workflow.created_by_profile_id as workflow_creator,
        draft.created_by_profile_id as draft_creator,
        snapshot.created_by_profile_id as snapshot_creator,
        run.created_by_profile_id as run_creator,
        submission.submitted_by_profile_id,
        allocation.content_owner_profile_id,
        allocation.content_bytes::float8 as allocation_content_bytes,
        run.submission_payload_bytes::float8 as submission_payload_bytes,
        owner_usage.unpublished_content_bytes::float8 as owner_content_bytes,
        owner_usage.unpublished_private_blob_bytes::float8 as owner_private_bytes,
        admin_usage.unpublished_content_bytes::float8 as admin_content_bytes,
        admin_usage.unpublished_private_blob_bytes::float8 as admin_private_bytes
      from workshop_packages package
      join workshop_package_version_workflows workflow
        on workflow.package_record_id = package.package_record_id
      join workshop_authoring_drafts draft on draft.work_item_id = workflow.work_item_id
      join workshop_validation_snapshots snapshot on snapshot.draft_id = draft.draft_id
      join workshop_validation_runs run on run.snapshot_id = snapshot.snapshot_id
      join workshop_submissions submission on submission.work_item_id = workflow.work_item_id
      join workshop_unpublished_quota_allocations allocation
        on allocation.package_record_id = package.package_record_id
      join workshop_profile_usage owner_usage on owner_usage.profile_id = package.owner_profile_id
      join workshop_profile_usage admin_usage on admin_usage.profile_id = $2
      where package.package_record_id = $1
    `, [ids.packageRecord, ids.other]);
    expect(accounting.rows).toMatchObject([{
      owner_profile_id: ids.owner,
      publisher_id: publisherId,
      workflow_creator: ids.other,
      draft_creator: ids.other,
      snapshot_creator: ids.other,
      run_creator: ids.other,
      submitted_by_profile_id: ids.other,
      content_owner_profile_id: ids.owner,
      owner_private_bytes: 4096,
      admin_content_bytes: 0,
      admin_private_bytes: 0,
    }]);
    const row = accounting.rows[0]!;
    expect(row.owner_content_bytes).toBe(row.allocation_content_bytes);
    expect(row.owner_content_bytes).toBe(row.submission_payload_bytes);
  });

  it.each([
    'wrong_base_release',
    'poisoned_release_asset',
    'wrong_environment',
  ] as const)('rejects %s before inherited validation evidence is frozen', async (failure) => {
    await createNextVersion();
    await saveNextPatchVersion();

    if (failure !== 'wrong_environment') {
      await withReplicaFixtureWrites(database, async () => {
        if (failure === 'wrong_base_release') {
          await database.query(`
            update workshop_package_version_workflows
            set base_release_id = $1
            where work_item_id = $2
          `, [ids.olderRelease, ids.workItem]);
        } else {
          await database.query(`
            update workshop_release_publication_objects
            set byte_length = byte_length + 1
            where object_id = (
              select object_id
              from workshop_package_release_assets
              where release_id = $1 and asset_id = $2
            )
          `, [ids.latestRelease, ids.asset]);
        }
      });
    }

    const validation = createTestValidationService(
      failure === 'wrong_environment' ? 'production' : 'preview',
    );
    await expect(inTransaction((transaction) => (
      validation.prepareValidationRun(owner, transaction, {
        schemaVersion: 1,
        data: { draftId: ids.draft, expectedRevision: 1 },
      })
    ))).rejects.toMatchObject({ code: 'SOURCE_BINDING_INVALID' });
    await expect(database.query(
      'select 1 from workshop_validation_snapshots',
    )).resolves.toMatchObject({ rows: [] });
  });

  it.each(['blob_identity', 'dimensions'] as const)(
    'rechecks inherited %s after validation and before submission promotion',
    async (tampering) => {
      await createNextVersion();
      await saveNextPatchVersion();

      const validation = createTestValidationService();
      const prepared = await inTransaction((transaction) => (
        validation.prepareValidationRun(owner, transaction, {
          schemaVersion: 1,
          data: { draftId: ids.draft, expectedRevision: 1 },
        })
      ));
      await expect(validation.executeValidationAttempt(
        prepared.validationRunId, ids.validationWorkflowRun,
      )).resolves.toMatchObject({
        kind: 'settled',
        run: { status: 'completed' },
      });

      await withReplicaFixtureWrites(database, async () => {
        if (tampering === 'blob_identity') {
          const poisonedSha256 = 'a'.repeat(64);
          await database.query(`
            update workshop_release_publication_objects
            set sha256 = $1,
                blob_id = $2,
                pathname = 'packages/' || package_record_id::text
                  || '/releases/' || version || '/assets/' || $1 || '.webp'
            where object_id = (
              select object_id
              from workshop_package_release_assets
              where release_id = $3 and asset_id = $4
            )
          `, [
            poisonedSha256,
            `sha256:${poisonedSha256}`,
            ids.latestRelease,
            ids.asset,
          ]);
        } else {
          await database.query(`
            update workshop_release_publication_objects
            set width = width + 1
            where object_id = (
              select object_id
              from workshop_package_release_assets
              where release_id = $1 and asset_id = $2
            )
          `, [ids.latestRelease, ids.asset]);
        }
      });

      await expect(inTransaction((transaction) => (
        validation.promoteValidatedSubmission(owner, transaction, {
          schemaVersion: 1,
          data: { draftId: ids.draft, expectedRevision: 1 },
        })
      ))).rejects.toMatchObject({ code: 'SOURCE_BINDING_INVALID' });
      await expect(database.query('select 1 from workshop_submissions')).resolves
        .toMatchObject({ rows: [] });
    },
  );

  it('conceals another publisher package and rejects an active workflow', async () => {
    await expect(inTransaction((transaction) => runPromise(persistNextVersionDraft(
      transaction,
      nextVersionRecord(other, ids.workItem),
    )))).resolves.toEqual({ ok: false, code: 'PACKAGE_NOT_FOUND' });

    await expect(inTransaction((transaction) => runPromise(persistNextVersionDraft(
      transaction,
      nextVersionRecord(owner, ids.activeWorkItem),
    )))).resolves.toMatchObject({ ok: true });
    await expect(inTransaction((transaction) => createWorkshopNextVersionDraft(
      owner,
      transaction,
      nextVersionCommand(ids.otherCreationRequest),
      () => ids.workItem,
    ))).rejects.toMatchObject({
      code: 'PACKAGE_WORKFLOW_ACTIVE',
    } satisfies Partial<WorkshopAuthoringError>);
  });

  it('replays one next-version creation without duplicating workflow quota', async () => {
    const created = await createNextVersion();

    await expect(createNextVersion(owner, [
      '019b1022-8a8e-7a86-96e8-3d458ac38018',
      '019b1022-8a8e-7a86-96e8-3d458ac38019',
    ])).resolves.toEqual(created);
    const counts = await database.query<{
      workflows: number;
      drafts: number;
      allocations: number;
    }>(`
      select
        (select count(*)::int from workshop_package_version_workflows) as workflows,
        (select count(*)::int from workshop_authoring_drafts) as drafts,
        (select count(*)::int from workshop_unpublished_quota_allocations) as allocations
    `, [], { rowMode: 'object' });
    expect(counts.rows[0]).toEqual({ workflows: 1, drafts: 1, allocations: 1 });
  });

  it('rechecks current package authorization before returning a replay', async () => {
    await createNextVersion();
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_packages
        set type = 'dlc', owner_profile_id = null, publisher_id = null
        where package_record_id = $1
      `, [ids.packageRecord]);
    });

    await expect(createNextVersion(owner, [
      '019b1022-8a8e-7a86-96e8-3d458ac3801e',
      '019b1022-8a8e-7a86-96e8-3d458ac3801f',
    ])).rejects.toMatchObject({ code: 'PACKAGE_NOT_FOUND' });
  });

  it('converges concurrent next-version retries on one workflow', async () => {
    const [left, right] = await Promise.all([
      createNextVersion(),
      createNextVersion(owner, [
        '019b1022-8a8e-7a86-96e8-3d458ac3801a',
        '019b1022-8a8e-7a86-96e8-3d458ac3801b',
      ]),
    ]);

    expect(right).toEqual(left);
    const workflows = await database.query<{ count: number }>(`
      select count(*)::int as count from workshop_package_version_workflows
    `, [], { rowMode: 'object' });
    expect(workflows.rows[0]?.count).toBe(1);
  });

  it('rejects reuse of a next-version request for a different package command', async () => {
    await createNextVersion();
    const generatedIds = [
      '019b1022-8a8e-7a86-96e8-3d458ac3801c',
      '019b1022-8a8e-7a86-96e8-3d458ac3801d',
    ][Symbol.iterator]();

    await expect(inTransaction((transaction) => createWorkshopNextVersionDraft(
      owner,
      transaction,
      {
        schemaVersion: 1,
        data: {
          clientRequestId: ids.creationRequest,
          packageRecordId: ids.other,
        },
      },
      () => generatedIds.next().value!,
    ))).rejects.toMatchObject({ code: 'CREATE_REQUEST_CONFLICT' });
  });

  it('rejects a release whose exact artifact entry overflows the mutable Draft wrapper', async () => {
    const emptyContentBytes = Buffer.byteLength(
      requireCanonicalJson(createInheritedEntryContent('')),
      'utf8',
    );
    const replacement = 'x'.repeat(
      WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES - emptyContentBytes,
    );
    const hostileRelease = createRelease(
      ids.latestRelease,
      ids.latestSubmission,
      '10.0.0',
      true,
      replacement,
    );
    const decoded = packageReleaseAuthoringSnapshotCodec.decode(
      hostileRelease.snapshotEnvelope,
    ).data.content.data.entries[entryId];
    if (!decoded || !('content' in decoded)) throw new Error('Expected hostile release entry');
    expect(Buffer.byteLength(requireCanonicalJson(decoded.content), 'utf8')).toBe(
      WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES,
    );
    expect(Buffer.byteLength(requireCanonicalJson(decoded), 'utf8')).toBeGreaterThan(
      WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES,
    );

    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_package_releases
        set content_hash = $1
        where release_id = $2
      `, [
        hostileRelease.sourceContentHash,
        ids.latestRelease,
      ]);
      await database.query(`
        update workshop_package_release_authoring_snapshots
        set source_content_hash = $1, snapshot_envelope = $2::jsonb, snapshot_hash = $3
        where release_id = $4
      `, [
        hostileRelease.sourceContentHash,
        JSON.stringify(hostileRelease.snapshotEnvelope),
        hostileRelease.snapshotHash,
        ids.latestRelease,
      ]);
    });
    const usageBefore = await database.query<{ unpublished_content_bytes: bigint }>(`
      select unpublished_content_bytes from workshop_profile_usage where profile_id = $1
    `, [ids.owner], { rowMode: 'object' });
    await expect(createNextVersion()).rejects.toMatchObject({
      code: 'PACKAGE_RELEASE_DATA_INVALID',
    } satisfies Partial<WorkshopAuthoringError>);
    await expect(database.query(
      'select 1 from workshop_package_version_workflows',
    )).resolves.toMatchObject({ rows: [] });
    await expect(database.query(
      'select 1 from workshop_authoring_drafts',
    )).resolves.toMatchObject({ rows: [] });
    const usageAfter = await database.query<{ unpublished_content_bytes: bigint }>(`
      select unpublished_content_bytes from workshop_profile_usage where profile_id = $1
    `, [ids.owner], { rowMode: 'object' });
    expect(usageAfter.rows[0]?.unpublished_content_bytes).toBe(
      usageBefore.rows[0]?.unpublished_content_bytes,
    );
  });

  it('rejects a valid snapshot bound to a different publication submission', async () => {
    await withReplicaFixtureWrites(database, async () => {
      await database.query(
        'update workshop_release_publications set submission_id = $2 where planned_release_id = $1',
        [ids.latestRelease, ids.nextSubmission],
      );
    });
    await expect(createNextVersion()).rejects.toMatchObject({ code: 'PACKAGE_RELEASE_DATA_INVALID' });
    await expect(database.query('select 1 from workshop_package_version_workflows')).resolves.toMatchObject({ rows: [] });
  });

  it('fails closed when the latest release snapshot hash no longer matches its envelope', async () => {
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_package_release_authoring_snapshots
        set snapshot_envelope = jsonb_set(
          snapshot_envelope,
          '{data,content,data,summary}',
          '"poisoned"'::jsonb
        )
        where release_id = $1
      `, [ids.latestRelease]);
    });
    await expect(createNextVersion()).rejects.toMatchObject({
      code: 'PACKAGE_RELEASE_DATA_INVALID',
    } satisfies Partial<WorkshopAuthoringError>);
    await expect(database.query(
      'select 1 from workshop_package_version_workflows',
    )).resolves.toMatchObject({ rows: [] });
  });
});

/** Creates, validates, submits and rejects version 10.0.1 through the shipped flows. */
async function rejectNextVersion(): Promise<Readonly<{ snapshotHash: string }>> {
  await createNextVersion();
  await saveNextPatchVersion();
  const validation = createTestValidationService();
  const prepared = await inTransaction((transaction) => validation.prepareValidationRun(
    owner,
    transaction,
    { schemaVersion: 1, data: { draftId: ids.draft, expectedRevision: 1 } },
  ));
  await validation.executeValidationAttempt(
    prepared.validationRunId,
    ids.validationWorkflowRun,
  );
  await inTransaction((transaction) => validation.promoteValidatedSubmission(
    owner,
    transaction,
    { schemaVersion: 1, data: { draftId: ids.draft, expectedRevision: 1 } },
  ));
  const submitted = await database.query<{ snapshot_hash: string }>(
    'select snapshot_hash from workshop_submission_lineage where submission_id = $1',
    [ids.nextSubmission],
    { rowMode: 'object' },
  );
  const snapshotHash = submitted.rows[0]?.snapshot_hash;
  if (!snapshotHash) throw new Error('Expected the submitted next version');

  await withReplicaFixtureWrites(database, async () => {
    await seedPublisher(ids.reviewer, reviewer.publisherId, 'Reviewer');
    await seedWorkshopRoleGrant(testDatabase, {
      roleGrantId: ids.reviewerRoleGrant, profileId: ids.reviewer, role: 'moderator',
    });
  });
  const review = createDrizzleWorkshopReviewDecisionStep({
    catalog: createTestValidationCatalog(),
    entryContent: () => {
      throw new Error('The rejection carries no entry feedback');
    },
    readPublicationPlanSelection: () => {
      throw new Error('A rejection freezes no publication plan');
    },
    analysis: async () => 'accepted',
  });
  await inTransaction((transaction) => review.decide(reviewer, transaction, {
    submissionId: ids.nextSubmission,
    mutationToken: projectReviewMutationToken({
      submissionId: ids.nextSubmission,
      snapshotHash,
    }),
    action: 'reject',
    reason: 'Describe the new snowfall entry.',
    feedback: [],
  }, null));
  return { snapshotHash };
}

async function readPackageWork() {
  const result = await database.query<{
    work_item_id: string;
    status: string;
    allocation_work_item_id: string | null;
    allocation_bytes: number | null;
  }>(`
    select
      workflow.work_item_id,
      workflow.status::text as status,
      allocation.work_item_id as allocation_work_item_id,
      allocation.content_bytes::int as allocation_bytes
    from workshop_package_version_workflows workflow
    left join workshop_unpublished_quota_allocations allocation
      on allocation.work_item_id = workflow.work_item_id
    where workflow.package_record_id = $1
    order by workflow.work_item_id
  `, [ids.packageRecord], { rowMode: 'object' });
  return result.rows;
}

async function readOwnerContentUsage(): Promise<number> {
  const result = await database.query<{ bytes: number }>(
    'select unpublished_content_bytes::int as bytes from workshop_profile_usage where profile_id = $1',
    [ids.owner],
    { rowMode: 'object' },
  );
  return Number(result.rows[0]?.bytes);
}

function createSupersedingNextVersion() {
  return createNextVersion(
    owner,
    [ids.supersedingWorkItem, ids.supersedingDraft],
    ids.otherCreationRequest,
  );
}

describe('Workshop next version after a rejected later version', () => {
  it('refuses a next version while the rejected work keeps the package allocation', async () => {
    await rejectNextVersion();
    const workBefore = await readPackageWork();
    const usageBefore = await readOwnerContentUsage();

    await expect(createSupersedingNextVersion()).rejects.toMatchObject({
      code: 'PACKAGE_WORKFLOW_ACTIVE',
    } satisfies Partial<WorkshopAuthoringError>);

    expect(workBefore).toEqual([expect.objectContaining({
      work_item_id: ids.workItem,
      status: 'rejected',
      allocation_work_item_id: ids.workItem,
    })]);
    await expect(readPackageWork()).resolves.toEqual(workBefore);
    await expect(readOwnerContentUsage()).resolves.toBe(usageBefore);
  });

  it('leaves the rejected work revisable after a refused next version', async () => {
    const { snapshotHash } = await rejectNextVersion();
    await expect(createSupersedingNextVersion()).rejects.toBeInstanceOf(WorkshopAuthoringError);

    await expect(inTransaction((transaction) => createDraftFromRejectedSubmission(
      transaction,
      {
        actor: owner,
        submissionId: ids.nextSubmission,
        expectedSnapshotHash: snapshotHash,
        workItemId: ids.revisionWorkItem,
        draftId: ids.revisionDraft,
      },
    ))).resolves.toMatchObject({ ok: true, changed: true });
    await expect(readPackageWork()).resolves.toEqual([
      expect.objectContaining({ work_item_id: ids.workItem, allocation_work_item_id: null }),
      expect.objectContaining({
        work_item_id: ids.revisionWorkItem,
        status: 'draft',
        allocation_work_item_id: ids.revisionWorkItem,
      }),
    ]);
  });

  it('offers the rejected editor a revision and no next version', async () => {
    await rejectNextVersion();

    const editor = await inTransaction((transaction) => readAuthoringEditorShell(
      transaction,
      owner,
      ids.draft,
      { validationCatalog: createTestValidationCatalog() },
    ));

    expect(editor).toMatchObject({
      stage: 'rejected',
      permissions: { canCreateRejectedRevision: true, canCreateNextVersion: false },
    });
  });

  it('offers a next version once no work keeps the package allocation', async () => {
    await rejectNextVersion();
    // Publishing the package's latest work releases its allocation.
    await database.query(
      'delete from workshop_unpublished_quota_allocations where package_record_id = $1',
      [ids.packageRecord],
    );

    const editor = await inTransaction((transaction) => readAuthoringEditorShell(
      transaction,
      owner,
      ids.draft,
      { validationCatalog: createTestValidationCatalog() },
    ));

    expect(editor).toMatchObject({
      latestRelease: { releaseId: ids.latestRelease },
      permissions: { canCreateRejectedRevision: false, canCreateNextVersion: true },
    });
  });

  it.each([
    ['published work', 'completed_work_retains_allocation', `
      update workshop_package_version_workflows set status = 'published'
      where package_record_id = $1
    `],
    ['no workflow', 'allocation_without_workflow', `
      update workshop_unpublished_quota_allocations
      set work_item_id = '019b1022-8a8e-7a86-96e8-3d458ac38020'
      where package_record_id = $1
    `],
  ])('fails closed when %s holds the package allocation', async (_owner, reason, corruption) => {
    await rejectNextVersion();
    await withReplicaFixtureWrites(database, () => database.query(
      corruption,
      [ids.packageRecord],
    ));

    await expect(createSupersedingNextVersion()).rejects.toMatchObject({
      code: 'DRAFT_DATA_INVALID',
      check: { reason },
    });
  });
});

function resetCommand(expectedRevision = 0) {
  return { schemaVersion: 1 as const, data: {
    draftId: ids.draft, packageRecordId: ids.packageRecord,
    expectedReleaseId: ids.latestRelease, expectedRevision,
  } };
}

async function createResetFixture() {
  await createNextVersion();
  return readCurrentDraft(ids.draft);
}

async function immutableReleaseRows() {
  return Promise.all([
    database.query('select * from workshop_package_releases order by release_id'),
    database.query('select * from workshop_package_release_authoring_snapshots order by release_id'),
    database.query('select * from workshop_package_release_assets order by release_id, asset_id'),
  ]).then(results => results.map(result => result.rows));
}

describe('Workshop reset to the existing published baseline', () => {
  it('keeps an unchanged historical draft at its saved revision until a real edit', async () => {
    const { draft } = await createResetFixture();
    // Entry-content 2 states no operations; its entries are the same additions.
    const historicalEntries = lowerWorkshopEntryOperations(draft.entries, 2);
    if (historicalEntries === null) throw new Error('Expected a Draft of additions');
    const historical = { schemaVersion: 4, data: { ...draft, contentVersion: 2, entries: historicalEntries } };
    const storedHash = sha256(historical);
    const storedBytes = Buffer.byteLength(requireCanonicalJson(historical), 'utf8');
    await withReplicaFixtureWrites(database, () => database.query(`
      update workshop_authoring_drafts
      set content_envelope = $2::jsonb, content_hash = $3, base_content_hash = $3,
        payload_bytes = $4, base_payload_bytes = $4
      where draft_id = $1
    `, [ids.draft, JSON.stringify(historical), storedHash, storedBytes]));

    const reset = await inTransaction(tx => resetWorkshopDraftToRelease(owner, tx, resetCommand()));
    expect(reset.response).toMatchObject({ changed: false, revision: 0 });
    await expect(database.query(
      'select content_hash from workshop_authoring_drafts where draft_id = $1', [ids.draft],
    )).resolves.toMatchObject({ rows: [{ content_hash: storedHash }] });

    await inTransaction(tx => updateWorkshopDraftBasic(owner, tx, { schemaVersion: 1, data: {
      draftId: ids.draft, expectedRevision: 0, version: draft.version, displayName: draft.displayName,
      summary: 'Updated after the upgrade', tags: [...draft.tags],
    } }));
    await expect(readCurrentDraft(ids.draft)).resolves.toMatchObject({
      revision: 1, draft: { summary: 'Updated after the upgrade' },
    });
  });

  it('restores exact authored content and old IDs while reconciling quota and private resource references', async () => {
    const baseline = await createResetFixture();
    const publishedBefore = await immutableReleaseRows();
    await seedActivePrivateImage();
    await seedTestEntryContentObjects(database, {
      profileId: ids.owner, packageRecordId: ids.packageRecord, draftId: ids.draft,
      attachedEntryId: regexEntryId, objects: [regexResource],
    });
    await inTransaction(async tx => {
      const mutation = await runPromise(persistWorkshopDraftMutation(tx, {
        actor: owner, draftId: ids.draft, expectedRevision: 0,
        reduce: current => ({
          draft: {
            ...current, version: '10.0.1', summary: 'Unpublished changes', dependencies: {},
            readme: 'Changed README', styles: { 'assets/new.css': 'body { color: red; }' },
            openingPresets: { [entryId]: { displayName: 'Changed preset', scope: 'partial', values: { protagonist: { race: 'Fox' } } } },
            entries: { [regexEntryId]: {
              type: 'regex', operation: 'add', name: 'Unpublished Regex', enabled: false, localId: '123e4567-e89b-42d3-a456-426614174000',
              source: { kind: 'draft_private', ...regexResource.source },
            } },
            assets: { [privateAssetId]: {
              label: 'Unpublished image', path: 'assets/mixed.webp', blobId: privateAssetBlobId,
              source: { kind: 'draft_private', privateObjectId: ids.privateObject, blobId: privateAssetBlobId },
            } },
            ordering: { worldbookOrder: [], regexOrder: [regexEntryId], scriptOrder: [], styleOrder: ['assets/new.css'], openingPresetOrder: [entryId] },
          },
          changedSlices: [
            { kind: 'basic', itemKey: '' }, { kind: 'relations', itemKey: '' }, { kind: 'assets', itemKey: '' },
            { kind: 'readme', itemKey: '' }, { kind: 'ordering', itemKey: '' }, { kind: 'opening_presets', itemKey: '' },
            { kind: 'entry', itemKey: entryId }, { kind: 'entry', itemKey: regexEntryId },
            { kind: 'style', itemKey: 'assets/theme.css' }, { kind: 'style', itemKey: 'assets/new.css' },
          ],
          identityDelta: { createdEntryIds: [regexEntryId], deletedEntryIds: [entryId], createdAssetIds: [privateAssetId], deletedAssetIds: [assetId] },
          result: null,
        }),
      }));
      if (!mutation.ok) throw new Error(mutation.code);
      await tx.insert(workshopDraftPrivateImageReferences).values({
        draftId: ids.draft, assetId: ids.privateAsset, privateObjectId: ids.privateObject, packageRecordId: ids.packageRecord,
      });
    });
    await withReplicaFixtureWrites(database, () => database.query(
      `update workshop_image_upload_intents set state = 'attached', attachment_fingerprint = $2,
        attached_draft_revision = 1, attached_asset_id = $3, attached_at = statement_timestamp()
        where upload_intent_id = $1`, [ids.uploadIntent, 'a'.repeat(64), ids.privateAsset],
    ));
    const result = await inTransaction(tx => resetWorkshopDraftToRelease(foreignAdmin, tx, resetCommand(1)));
    expect(result.response).toMatchObject({ draftId: ids.draft, revision: 2, changed: true, releaseId: ids.latestRelease });
    expect((await readCurrentDraft(ids.draft)).draft).toEqual(baseline.draft);
    expect(await immutableReleaseRows()).toEqual(publishedBefore);
    await expect(database.query('select work_item_id, base_release_id, completed_at from workshop_package_version_workflows where work_item_id = $1', [ids.workItem]))
      .resolves.toMatchObject({ rows: [{ work_item_id: ids.workItem, base_release_id: ids.latestRelease, completed_at: null }] });
    await expect(database.query('select 1 from workshop_draft_private_image_references where draft_id = $1', [ids.draft])).resolves.toMatchObject({ rows: [] });
    await expect(database.query('select 1 from workshop_draft_entry_content_references where draft_id = $1', [ids.draft])).resolves.toMatchObject({ rows: [] });
    await expect(database.query('select state, reference_count from workshop_private_image_objects order by private_object_id'))
      .resolves.toMatchObject({ rows: [{ state: 'pending_delete', reference_count: 0 }, { state: 'pending_delete', reference_count: 0 }] });
    const quota = await database.query<{ content_bytes: bigint; payload_bytes: bigint; unpublished_content_bytes: bigint }>(`
      select allocation.content_bytes, draft.payload_bytes, usage.unpublished_content_bytes
      from workshop_unpublished_quota_allocations allocation
      join workshop_authoring_drafts draft on draft.work_item_id = allocation.work_item_id
      join workshop_profile_usage usage on usage.profile_id = allocation.content_owner_profile_id
      where allocation.package_record_id = $1
    `, [ids.packageRecord]);
    expect(Number(quota.rows[0]?.content_bytes)).toBe(result.response.payloadBytes);
    expect(Number(quota.rows[0]?.unpublished_content_bytes)).toBe(result.response.payloadBytes);
    expect(Number(quota.rows[0]?.payload_bytes)).toBe(result.response.payloadBytes);
    await expect(database.query(
      'select topic, aggregate_id from workshop_cleanup_outbox where outbox_id = any($1::uuid[])',
      [result.cleanupOutboxIds],
    )).resolves.toMatchObject({ rows: [{ topic: 'asset_gc', aggregate_id: ids.privateObject }] });
    // A later one-section reset must not advance unchanged slices already written by the first reset.
    await inTransaction(tx => updateWorkshopDraftBasic(owner, tx, { schemaVersion: 1, data: {
      draftId: ids.draft, expectedRevision: 2, version: '10.0.2', displayName: baseline.draft.displayName,
      summary: baseline.draft.summary, tags: [...baseline.draft.tags],
    } }));
    const partial = await inTransaction(tx => resetWorkshopDraftToRelease(owner, tx, resetCommand(3)));
    expect(partial.response).toMatchObject({ revision: 4, changed: true });
    expect((await readCurrentDraft(ids.draft)).draft).toEqual(baseline.draft);
  });

  it('refuses stale revisions, a different package, a different release and an unrelated actor without changing the draft', async () => {
    const baseline = await createResetFixture();
    const attempts = [
      { actor: owner, command: resetCommand(1), code: 'DRAFT_REVISION_CONFLICT' },
      { actor: owner, command: { ...resetCommand(), data: { ...resetCommand().data, packageRecordId: ids.other } }, code: 'DRAFT_NOT_FOUND' },
      { actor: owner, command: { ...resetCommand(), data: { ...resetCommand().data, expectedReleaseId: ids.olderRelease } }, code: 'PACKAGE_RELEASE_NOT_FOUND' },
      { actor: other, command: resetCommand(), code: 'DRAFT_NOT_FOUND' },
    ];
    for (const attempt of attempts) await expect(inTransaction(tx => resetWorkshopDraftToRelease(attempt.actor, tx, attempt.command)))
      .rejects.toMatchObject({ code: attempt.code });
    expect(await readCurrentDraft(ids.draft)).toEqual(baseline);
  });

  it('refuses a frozen workflow', async () => {
    await createResetFixture();
    await withReplicaFixtureWrites(database, async () => {
      await database.query("update workshop_package_version_workflows set status = 'awaiting_review' where work_item_id = $1", [ids.workItem]);
      await database.query('update workshop_authoring_drafts set frozen_at = statement_timestamp() where draft_id = $1', [ids.draft]);
    });
    await expect(inTransaction(tx => resetWorkshopDraftToRelease(owner, tx, resetCommand())))
      .rejects.toMatchObject({ code: 'DRAFT_NOT_EDITABLE' });
  });

  it('refuses a changed published baseline without rebasing the existing workflow', async () => {
    const baseline = await createResetFixture();
    await withReplicaFixtureWrites(database, () => seedRelease(createRelease(ids.validationSnapshot, ids.nextSubmission, '11.0.0', false), false));
    await expect(inTransaction(tx => resetWorkshopDraftToRelease(owner, tx, resetCommand())))
      .rejects.toMatchObject({ code: 'PACKAGE_RELEASE_NOT_FOUND', check: { reason: 'published_release_changed' } });
    expect(await readCurrentDraft(ids.draft)).toEqual(baseline);
  });
});
