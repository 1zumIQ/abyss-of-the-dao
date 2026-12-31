import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import { storedSubmissionContentDataSchema } from '@daoyuan/domain/submission/content';
import { isWorkshopEntityAddition } from '@daoyuan/domain/entry-content/facts';
import { createDymodTestWorldbook, dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';

import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  seedWorkshopPackage,
  seedWorkshopProfileUsage,
  seedWorkshopPublisherProfile,
  seedWorkshopReviewDecision,
  seedWorkshopSubmission,
  seedWorkshopValidationRun,
  seedWorkshopValidationSnapshot,
  seedWorkshopVersionWorkflow,
} from '@daoyuan/database/testing/workshop/fixtures';
import {
  workshopAuthoringDrafts,
  workshopDraftPrivateImageReferences,
  workshopPackageAssetIdentities,
  workshopPackageReleaseAuthoringSnapshots,
  workshopValidationRuns,
} from '@daoyuan/database/workshop/schema';

import {
  authoringDraftDataSchema,
  materializedAuthoringDraftDataSchema,
  type AuthoringDraftData,
} from '@daoyuan/domain/mod-content/draft';
import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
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
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  projectAuthoringDraftToSubmissionContent,
} from '@daoyuan/domain/submission/content';
import {
  storedValidationSnapshotDataSchema,
} from '@daoyuan/domain/submission/validation-snapshot';
import {
  encodeSubmissionContent,
  encodeValidationExecutionReport,
} from '@daoyuan/validation/server/canonical';
import {
  encodeSubmissionCandidate,
} from '@daoyuan/validation/server/submission-projection';
import { createStaticWorkshopValidationCatalogPort, encodeValidationSnapshotFixture } from '@daoyuan/validation/testing/static-catalog';
import {
  expectValidationSnapshotEnvelopesAreProjected,
  inLoggedTransaction,
  type QueryLogEntry,
} from '@daoyuan/database/testing/workshop/query-log';
import { reviewDecisionDetailsCodec } from '@daoyuan/review/domain';
import {
  trustedCatalogSnapshotCodec,
  trustedCatalogSnapshotDataSchemaV2,
} from '@daoyuan/domain/resolution/contracts';
import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { createDiscordSessionToken } from '@daoyuan/auth/session/server';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import { readWorkshopFailurePhase } from '@daoyuan/workshop-observability/server/failure-phase';
import { withReplicaFixtureWrites } from '@daoyuan/database/testing/workshop/pglite';
import { shareWorkshopPGliteDatabaseAcrossFile } from '@daoyuan/database/testing/workshop/file-database';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';

import { encodeAuthoringDraftForStorage } from '@daoyuan/editor/drafts/draft-storage';
import { encodeAuthoringDraftSliceForStorage } from '@daoyuan/editor/drafts/draft-slice-storage';
import type {
  AuthoringDraftSliceAddressV2,
} from '@daoyuan/domain/mod-content/draft-slices';
import {
  seedAuthoringDraftSlice,
  seedEncodedAuthoringDraft,
  seedPackageRelease,
  seedPrivateImageObject,
  seedRows,
  storeAuthoringDraft,
  storeAuthoringDraftEnvelope,
} from './__fixtures__/authoring-seed';
import { readAuthoringDashboardPage } from './dashboard-query';
import { DEFAULT_AUTHORING_DASHBOARD_QUERY, type WorkshopAuthoringDashboardQueryV1 } from '@daoyuan/editor/authoring/domain/dashboard-page';
import {
  readAuthoringEditorPageBundle,
  readAuthoringEditorShell,
  readAuthoringValidationFindings,
  type AuthoringEditorQueryOptions,
} from './editor-query';
import { createVerifiedValidationReportCache } from './verified-validation-reports';
import {
  readAuthoringAssets,
  readAuthoringEditorBasic,
  readAuthoringEditorRelations,
  readAuthoringEntry,
  readAuthoringEntryList,
  readAuthoringOpeningPresets,
  readAuthoringReadme,
  readAuthoringStyle,
  readAuthoringStyleList,
} from './section-read-query';
import {
  encodeAuthoringReadResponse,
  type WorkshopAuthoringEditorPageRequest,
  type WorkshopAuthoringEditorPageSection,
} from './read-model';

const ids = {
  owner: '019b1022-8a8e-7a86-96e8-3d458ac39001',
  admin: '019b1022-8a8e-7a86-96e8-3d458ac39002',
  package: '019b1022-8a8e-7a86-96e8-3d458ac39003',
  terminalWorkItem: '019b1022-8a8e-7a86-96e8-3d458ac39004',
  terminalDraft: '019b1022-8a8e-7a86-96e8-3d458ac39005',
  activeWorkItem: '019b1022-8a8e-7a86-96e8-3d458ac39006',
  activeDraft: '019b1022-8a8e-7a86-96e8-3d458ac39007',
  dlcPackage: '019b1022-8a8e-7a86-96e8-3d458ac39008',
  dlcWorkItem: '019b1022-8a8e-7a86-96e8-3d458ac39009',
  dlcDraft: '019b1022-8a8e-7a86-96e8-3d458ac3900a',
  removedPackage: '019b1022-8a8e-7a86-96e8-3d458ac3900b',
  removedWorkItem: '019b1022-8a8e-7a86-96e8-3d458ac3900c',
  removedDraft: '019b1022-8a8e-7a86-96e8-3d458ac3900d',
  entry: '019b1022-8a8e-7a86-96e8-3d458ac3900e',
  asset: '019b1022-8a8e-7a86-96e8-3d458ac3900f',
  privateObject: '019b1022-8a8e-7a86-96e8-3d458ac39010',
  sourceIntent: '019b1022-8a8e-7a86-96e8-3d458ac39011',
  snapshot: '019b1022-8a8e-7a86-96e8-3d458ac39012',
  validationRun: '019b1022-8a8e-7a86-96e8-3d458ac39013',
  submission: '019b1022-8a8e-7a86-96e8-3d458ac39016',
  decision: '019b1022-8a8e-7a86-96e8-3d458ac39017',
  feedback: '019b1022-8a8e-7a86-96e8-3d458ac39018',
  auditEvent: '019b1022-8a8e-7a86-96e8-3d458ac39019',
  removedRelease: '019b1022-8a8e-7a86-96e8-3d458ac39020',
  removedPublication: '019b1022-8a8e-7a86-96e8-3d458ac39021',
  removedBuild: '019b1022-8a8e-7a86-96e8-3d458ac39022',
  removedDecision: '019b1022-8a8e-7a86-96e8-3d458ac39023',
  removedSubmission: '019b1022-8a8e-7a86-96e8-3d458ac39024',
  removedValidation: '019b1022-8a8e-7a86-96e8-3d458ac39025',
  removedArtifact: '019b1022-8a8e-7a86-96e8-3d458ac39026',
  newerValidation: '019b1022-8a8e-7a86-96e8-3d458ac39027',
} as const;

const ownerPublisherId = `pub_v1_${'a'.repeat(32)}`;
const adminPublisherId = `pub_v1_${'b'.repeat(32)}`;
const owner: WorkshopActor = {
  profileId: ids.owner,
  publisherId: ownerPublisherId,
  status: 'active',
  roles: [],
};
const admin: WorkshopActor = {
  profileId: ids.admin,
  publisherId: adminPublisherId,
  status: 'active',
  roles: ['admin'],
};
const bannedOwner: WorkshopActor = { ...owner, status: 'banned' };
const assetId = `asset_${ids.asset}`;
const fallbackAssetId = 'asset_019b1022-8a8e-7a86-96e8-3d458ac39028';
const alternateAssetId = 'asset_019b1022-8a8e-7a86-96e8-3d458ac39029';
const coverAssetId = 'asset_019b1022-8a8e-7a86-96e8-3d458ac3902a';
const fallbackPrivateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac3902b';
const alternatePrivateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac3902c';
const coverPrivateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac3902d';
const entryId = `entry_${ids.entry}`;
const assetSha256 = 'd'.repeat(64);
const assetBlobId = `sha256:${assetSha256}`;
const reviewQueueSummaryEnvelope = {
  schemaVersion: 1,
  data: {
    packageId: `mod:${ownerPublisherId}.snow`,
    packageType: 'mod',
    version: '1.0.0',
    displayName: 'Snow',
  },
} as const;

function createValidationFixtureDraft() {
  return authoringDraftDataSchema.parse({
    contentVersion: dymodTestContentVersion,
    openingPresets: {},
    version: '1.0.0',
    displayName: 'Snow',
    summary: 'A small Workshop test package.',
    tags: ['story', 'visual'],
    dependencies: { 'daoyuan.core': '^5.2.0' },
    conflicts: {},
    entries: {
      [entryId]: {
        type: 'worldbook',
        operation: 'add',
        content: {
          displayName: 'Snow',
          images: [],
          worldbook: {
            ...createDymodTestWorldbook(),
            id: 0,
            comment: 'Snow',
            content: 'A quiet field of snow.',
          },
        },
      },
    },
    ordering: {
      openingPresetOrder: [],
      worldbookOrder: [entryId],
      regexOrder: [],
      styleOrder: [],
      scriptOrder: [],
    },
    readme: null,
    styles: {},
    assets: {},
  });
}

function createTrustedCatalogFixture() {
  return trustedCatalogSnapshotDataSchemaV2.parse({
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

let testDatabase: WorkshopPGliteTestDatabase;
let database: WorkshopPGliteTestDatabase['database'];
const editorQueryOptions: AuthoringEditorQueryOptions = {
  validationCatalog: createStaticWorkshopValidationCatalogPort(
    createTrustedCatalogFixture(),
  ),
};

function createReadModel(options: AuthoringEditorQueryOptions = editorQueryOptions) {
  return {
    readDashboard: (transaction: WorkshopDatabaseTransaction, actor: WorkshopActor) =>
      readAuthoringDashboardPage(transaction, actor, DEFAULT_AUTHORING_DASHBOARD_QUERY),
    readEditorShell: (transaction: WorkshopDatabaseTransaction, actor: WorkshopActor, draftId: string) => (
      readAuthoringEditorShell(transaction, actor, draftId, options)
    ),
    readEditorPageBundle: <Section extends WorkshopAuthoringEditorPageSection>(
      transaction: WorkshopDatabaseTransaction,
      actor: WorkshopActor,
      draftId: string,
      request: WorkshopAuthoringEditorPageRequest<Section>,
    ) => (
      readAuthoringEditorPageBundle(transaction, actor, draftId, request, options)
    ),
    readEditorBasic: readAuthoringEditorBasic,
    readEditorRelations: readAuthoringEditorRelations,
    readEntryList: readAuthoringEntryList,
    readEntry: readAuthoringEntry,
    readReadme: readAuthoringReadme,
    readStyleList: readAuthoringStyleList,
    readStyle: readAuthoringStyle,
    readAssets: readAuthoringAssets,
    readValidationFindings: (
      transaction: WorkshopDatabaseTransaction,
      actor: WorkshopActor,
      address: Readonly<{ draftId: string; offset: number }>,
    ) => readAuthoringValidationFindings(transaction, actor, address, options),
  };
}

const readModel = createReadModel();

function environment(): Readonly<Record<string, string>> {
  return {
    DAOYUAN_ENVIRONMENT: 'development',
    DAOYUAN_AUTH_SESSION_SECRET: Buffer.alloc(32, 4).toString('base64'),
    [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring]: JSON.stringify({
      schemaVersion: 1,
      data: {
        active: { keyVersion: 2, key: Buffer.alloc(32, 1).toString('base64') },
        retained: [],
      },
    }),
    [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.publisherKey]: JSON.stringify({
      schemaVersion: 1,
      data: { keyVersion: 3, key: Buffer.alloc(32, 3).toString('base64') },
    }),
  };
}

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((db) => db.transaction(operation));
}

const emptyOrdering = {
  openingPresetOrder: [], worldbookOrder: [], regexOrder: [], styleOrder: [], scriptOrder: [],
};

function insertDraft(
  draftId: string,
  workItemId: string,
  displayName: string,
  frozen: boolean,
) {
  return seedEncodedAuthoringDraft(testDatabase, {
    draftId,
    workItemId,
    createdByProfileId: ids.owner,
    frozenAt: frozen ? new Date('2026-07-19T01:00:00.000Z') : null,
    draft: { ...createValidationFixtureDraft(), displayName, entries: {}, ordering: emptyOrdering },
  });
}

function privateDraftAsset(
  label: string,
  path: string,
  privateObjectId: string,
  sha256: string,
) {
  const blobId = `sha256:${sha256}` as const;
  return {
    label,
    path,
    blobId,
    source: { kind: 'draft_private' as const, privateObjectId, blobId },
  };
}

function replaceActiveDraftAssets(assets: AuthoringDraftData['assets']): Promise<void> {
  return withReplicaFixtureWrites(database, () => storeAuthoringDraft(testDatabase, ids.activeDraft, {
    ...createValidationFixtureDraft(),
    displayName: 'Active',
    assets,
  }));
}

function replaceActiveDraftEnvelope(envelope: unknown, revision = 0): Promise<void> {
  return withReplicaFixtureWrites(database, () => (
    storeAuthoringDraftEnvelope(testDatabase, ids.activeDraft, envelope, { revision })
  ));
}

async function insertActiveDraftSliceEnvelope(
  address: AuthoringDraftSliceAddressV2,
  envelope: unknown,
  revision = 1,
): Promise<void> {
  await withReplicaFixtureWrites(database, () => seedAuthoringDraftSlice(testDatabase, {
    draftId: ids.activeDraft, address, envelope, draftRevision: revision,
  }));
}

async function submitActiveWorkflowWithCover(): Promise<void> {
  const coverSha256 = '9'.repeat(64);
  const coverBlobId = `sha256:${coverSha256}` as const;
  const submittedDraft = encodeAuthoringDraftForStorage(authoringDraftDataSchema.parse({
    ...createValidationFixtureDraft(),
    displayName: 'Submitted Snow',
    assets: {
      [coverAssetId]: privateDraftAsset(
        'Submitted cover',
        WORKSHOP_DYMOD_COVER_ASSET_PATH,
        coverPrivateObjectId,
        coverSha256,
      ),
    },
  }));
  const projected = projectAuthoringDraftToSubmissionContent({
    packageId: `mod:${ownerPublisherId}.snow`,
    packageType: 'mod',
    draft: { schemaVersion: 3, data: materializedAuthoringDraftDataSchema.parse(submittedDraft.envelope.data) },
    assetSources: {
      [coverAssetId]: {
        kind: 'draft_private',
        environment: 'preview',
        privateObjectId: coverPrivateObjectId,
        blobId: coverBlobId,
        sha256: coverSha256,
        mimeType: 'image/webp',
        normalizerVersion: 'static-lossless-webp-v3',
        width: 1_600,
        height: 900,
        byteLength: 4_096,
        blurDataURL: 'data:image/webp;base64,AAAA',
      },
    },
  });
  if (!projected.success) {
    throw new Error('Expected valid submitted content');
  }
  const candidate = encodeSubmissionContent(storedSubmissionContentDataSchema.parse(projected.data));
  const rejection = reviewDecisionDetailsCodec.encode({
    outcome: 'rejected',
    reason: 'Fixture decision removed before reading the awaiting-review card.',
    feedback: [],
  });

  await withReplicaFixtureWrites(database, async () => {
    await removeActiveWorkflow();
    await insertRejectedSubmissionEvidence({
      detailsEnvelope: rejection,
      detailsHash: canonicalJsonSha256(rejection),
      contentEnvelope: candidate.envelope,
      contentHash: candidate.contentHash,
      payloadBytes: candidate.payloadBytes,
    });
    await database.query(
      'delete from workshop_review_decisions where decision_id = $1',
      [ids.decision],
    );
    await database.query(`
      update workshop_package_version_workflows set
        status = 'awaiting_review', completed_at = null,
        updated_at = '2026-07-19T02:00:01Z'
      where work_item_id = $1
    `, [ids.terminalWorkItem]);
  });
}

/** Makes the rejected terminal workflow the package's current workflow. */
async function removeActiveWorkflow(): Promise<void> {
  await database.query('delete from workshop_authoring_drafts where draft_id = $1', [ids.activeDraft]);
  await database.query('delete from workshop_package_version_workflows where work_item_id = $1', [ids.activeWorkItem]);
}

async function insertRejectedSubmissionEvidence(input: Readonly<{
  detailsEnvelope: unknown;
  detailsHash: string;
  contentEnvelope?: unknown;
  contentHash: string;
  payloadBytes?: number;
}>): Promise<void> {
  const validationResult = { schemaVersion: 1, data: {} };
  await seedWorkshopValidationSnapshot(testDatabase, {
    snapshotId: ids.snapshot,
    packageRecordId: ids.package,
    workItemId: ids.terminalWorkItem,
    draftId: ids.terminalDraft,
    sourceDraftHash: input.contentHash,
    snapshotHash: input.contentHash,
    contentEnvelope: {
      schemaVersion: 1,
      data: {
        catalogHash: input.contentHash,
        trustedCatalog: { schemaVersion: 1, data: {} },
        assetSources: {},
      },
    },
    payloadBytes: 1,
    createdByProfileId: ids.owner,
    createdAt: new Date('2026-07-19T02:00:00Z'),
  });
  await seedWorkshopValidationRun(testDatabase, {
    validationRunId: ids.validationRun,
    snapshotId: ids.snapshot,
    rulesetVersion: 'authoring-read-v1',
    reportEnvelope: validationResult,
    reportHash: input.contentHash,
    submissionCandidateEnvelope: input.contentEnvelope ?? validationResult,
    submissionContentHash: input.contentHash,
    submissionPayloadBytes: input.payloadBytes ?? 1,
    createdByProfileId: ids.owner,
    createdAt: new Date('2026-07-19T02:00:00Z'),
    deadlineAt: new Date('2026-07-19T02:01:00Z'),
    startedAt: new Date('2026-07-19T02:00:00Z'),
    completedAt: new Date('2026-07-19T02:00:01Z'),
    updatedAt: new Date('2026-07-19T02:00:01Z'),
  });
  await seedWorkshopSubmission(testDatabase, {
    submissionId: ids.submission,
    packageRecordId: ids.package,
    packageId: `mod:${ownerPublisherId}.snow`,
    workItemId: ids.terminalWorkItem,
    validationRunId: ids.validationRun,
    contentHash: input.contentHash,
    reviewQueueSummaryEnvelope,
    version: '1.0.0',
    submittedByProfileId: ids.owner,
    submittedAt: new Date('2026-07-19T02:00:00Z'),
  });
  await seedWorkshopReviewDecision(testDatabase, {
    decisionId: ids.decision,
    submissionId: ids.submission,
    packageRecordId: ids.package,
    outcome: 'rejected',
    reviewerProfileId: ids.admin,
    reviewerEffectiveRole: 'admin',
    detailsEnvelope: input.detailsEnvelope,
    detailsHash: input.detailsHash,
    auditEventId: ids.auditEvent,
    decidedAt: new Date('2026-07-19T02:30:00Z'),
  });
}

async function seedDashboard(): Promise<void> {
  const removedContentHash = 'a'.repeat(64);
  await withReplicaFixtureWrites(database, async () => {
    for (const [profileId, publisherId, name, usage] of [
      [ids.owner, ownerPublisherId, 'Owner', [4096, 8192, 1024]],
      [ids.admin, adminPublisherId, 'Admin', [0, 0, 0]],
    ] as const) {
      await seedWorkshopPublisherProfile(testDatabase, {
        profileId, publisherId, lastKnownUsername: name.toLowerCase(), lastKnownDisplayName: name,
      });
      await seedWorkshopProfileUsage(testDatabase, {
        profileId,
        unpublishedContentBytes: usage[0],
        unpublishedPrivateBlobBytes: usage[1],
        privateBlobReservedBytes: usage[2],
      });
    }
    await seedWorkshopPackage(testDatabase, {
      packageRecordId: ids.package, slug: 'snow', ownerProfileId: ids.owner, publisherId: ownerPublisherId,
    });
    await seedWorkshopVersionWorkflow(testDatabase, {
      workItemId: ids.terminalWorkItem,
      packageRecordId: ids.package,
      status: 'rejected',
      createdByProfileId: ids.owner,
      createdAt: new Date('2026-07-19T02:00:00Z'),
      updatedAt: new Date('2026-07-19T02:00:00Z'),
      completedAt: new Date('2026-07-19T02:00:00Z'),
    });
    await seedWorkshopVersionWorkflow(testDatabase, {
      workItemId: ids.activeWorkItem,
      packageRecordId: ids.package,
      createdByProfileId: ids.owner,
      createdAt: new Date('2026-07-19T01:00:00Z'),
      updatedAt: new Date('2026-07-19T01:00:00Z'),
    });
    await insertDraft(ids.terminalDraft, ids.terminalWorkItem, 'Terminal', true);
    await insertDraft(ids.activeDraft, ids.activeWorkItem, 'Active', false);

    await seedWorkshopPackage(testDatabase, {
      packageRecordId: ids.dlcPackage, type: 'dlc', slug: 'official', createdByProfileId: ids.admin,
    });
    await seedWorkshopVersionWorkflow(testDatabase, {
      workItemId: ids.dlcWorkItem, packageRecordId: ids.dlcPackage, createdByProfileId: ids.admin,
    });
    await insertDraft(ids.dlcDraft, ids.dlcWorkItem, 'Official', false);

    await seedWorkshopPackage(testDatabase, {
      packageRecordId: ids.removedPackage,
      slug: 'removed',
      ownerProfileId: ids.owner,
      publisherId: ownerPublisherId,
      firstPublishedAt: new Date('2026-07-19T00:00:00Z'),
      deletedAt: new Date('2026-07-19T03:00:00Z'),
      deletedByProfileId: ids.owner,
      availabilityRevision: 1,
      availabilityUpdatedAt: new Date('2026-07-19T03:00:00Z'),
      createdAt: new Date('2026-07-19T00:00:00Z'),
      updatedAt: new Date('2026-07-19T03:00:00Z'),
    });
    await seedWorkshopVersionWorkflow(testDatabase, {
      workItemId: ids.removedWorkItem,
      packageRecordId: ids.removedPackage,
      status: 'published',
      createdByProfileId: ids.owner,
      completedAt: new Date('2026-07-19T01:00:00Z'),
    });
    await insertDraft(ids.removedDraft, ids.removedWorkItem, 'Removed', true);
    await seedPackageRelease(testDatabase, {
      releaseId: ids.removedRelease,
      releasePublicationId: ids.removedPublication,
      buildId: ids.removedBuild,
      packageRecordId: ids.removedPackage,
      contentHash: removedContentHash,
      version: '1.0.0',
      displayName: 'Removed',
      summary: 'A small Workshop test package.',
      artifactObjectId: ids.removedArtifact,
      publishedAt: new Date('2026-07-19T00:00:00Z'),
    });
    await seedWorkshopSubmission(testDatabase, {
      submissionId: ids.removedSubmission,
      packageRecordId: ids.removedPackage,
      packageId: `mod:${ownerPublisherId}.removed`,
      workItemId: ids.removedWorkItem,
      validationRunId: ids.removedValidation,
      contentHash: removedContentHash,
      reviewQueueSummaryEnvelope: {
        schemaVersion: 1,
        data: {
          packageId: `mod:${ownerPublisherId}.removed`,
          packageType: 'mod',
          version: '1.0.0',
          displayName: 'Removed',
        },
      },
      version: '1.0.0',
      submittedByProfileId: ids.owner,
      submittedAt: new Date('2026-07-19T00:00:00Z'),
    });
    await seedRows(testDatabase, workshopPackageReleaseAuthoringSnapshots, {
      releaseId: ids.removedRelease,
      sourceSubmissionId: ids.removedSubmission,
      sourceContentHash: removedContentHash,
      snapshotEnvelope: {
        schemaVersion: 1,
        data: {
          releaseId: ids.removedRelease,
          sourceSubmissionId: ids.removedSubmission,
          sourceContentHash: removedContentHash,
        },
      },
      snapshotHash: removedContentHash,
    });
  });
}

const fileDatabase = shareWorkshopPGliteDatabaseAcrossFile();

beforeEach(async () => {
  testDatabase = await fileDatabase.reset();
  database = testDatabase.database;
  await seedDashboard();
});

describe('Workshop authoring private read models', () => {
  it('pages the admin ownership scope before loading Draft content and keeps equal-name ordering stable', async () => {
    const foreignPackage = '019b1022-8a8e-7a86-96e8-3d458ac39061';
    const foreignWorkflow = '019b1022-8a8e-7a86-96e8-3d458ac39062';
    const foreignDraft = '019b1022-8a8e-7a86-96e8-3d458ac39063';
    await withReplicaFixtureWrites(database, async () => {
      await seedWorkshopPackage(testDatabase, {
        packageRecordId: foreignPackage, type: 'dlc', slug: 'another', createdByProfileId: ids.owner,
      });
      await seedWorkshopVersionWorkflow(testDatabase, {
        workItemId: foreignWorkflow, packageRecordId: foreignPackage, createdByProfileId: ids.owner,
      });
      await insertDraft(foreignDraft, foreignWorkflow, 'active', false);
    });

    const mine = await inTransaction((tx) => readAuthoringDashboardPage(tx, admin, DEFAULT_AUTHORING_DASHBOARD_QUERY));
    expect(mine.packages.map((item) => item.packageRecordId)).toEqual([ids.dlcPackage]);
    expect(mine.pagination.totalCount).toBe(1);

    const query = { ...DEFAULT_AUTHORING_DASHBOARD_QUERY, ownership: 'others' as const, sort: 'name' as const, limit: 1 };
    const first = await inTransaction((tx) => readAuthoringDashboardPage(tx, admin, query));
    expect(first.packages.map((item) => item.packageRecordId)).toEqual([foreignPackage]);
    expect(first.pagination.totalCount).toBe(2);
    const second = await inTransaction((tx) => readAuthoringDashboardPage(tx, admin, { ...query, offset: 1 }));
    expect(second.packages.map((item) => item.packageRecordId)).toEqual([ids.package]);
    expect(second.pagination.totalCount).toBe(2);

    await expect(inTransaction((tx) => readAuthoringDashboardPage(tx, owner, query)))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
    await insertActiveDraftSliceEnvelope({ kind: 'assets', itemKey: '' }, {
      schemaVersion: 4, data: { present: true, value: null },
    });
    await expect(inTransaction((tx) => readAuthoringDashboardPage(tx, admin, query)))
      .resolves.toMatchObject({ packages: [{ packageRecordId: foreignPackage }] });
  });

  it('reads Dashboard and section summaries without decoding unrelated large entry bodies', async () => {
    const draft = createValidationFixtureDraft();
    const entry = draft.entries[entryId]!;
    if (!isWorkshopEntityAddition(entry)) throw new Error('Expected a worldbook addition fixture');
    await replaceActiveDraftEnvelope({
      schemaVersion: 3,
      data: {
        ...draft,
        displayName: 'Active',
        entries: {
          [entryId]: {
            ...entry,
            content: {
              ...entry.content,
              worldbook: { ...entry.content.worldbook, content: { invalidBody: true } },
            },
          },
        },
        readme: '正文'.repeat(512 * 1024),
        styles: { 'assets/large.css': '雪'.repeat(512 * 1024) },
        ordering: { ...draft.ordering, styleOrder: ['assets/large.css'] },
      },
    });
    const result = await inTransaction(async (transaction) => ({
      dashboard: await readModel.readDashboard(transaction, owner),
      shell: await readModel.readEditorShell(transaction, owner, ids.activeDraft),
      basic: await readModel.readEditorBasic(transaction, owner, ids.activeDraft),
      entries: await readModel.readEntryList(transaction, owner, ids.activeDraft),
      styles: await readModel.readStyleList(transaction, owner, ids.activeDraft),
      basicPage: await readModel.readEditorPageBundle(transaction, owner, ids.activeDraft, { section: 'basic' }),
    }));
    expect(result.dashboard.packages.find(({ slug }) => slug === 'snow')).toMatchObject({ displayName: 'Active', version: '1.0.0' });
    expect(result.shell).toMatchObject({ contentSummary: { entryCount: 1, styleCount: 1, hasReadme: true } });
    expect(result.basic?.displayName).toBe('Active');
    expect(result.entries?.entries).toEqual([{ entryId, type: 'worldbook', operation: 'add', localId: 0, label: 'Snow', order: 0 }]);
    expect(result.styles?.styles).toEqual([{ path: 'assets/large.css', order: 0, byteLength: 3 * 512 * 1024 }]);
    expect(result.basicPage).toMatchObject({ editable: true, redirectSection: null, basic: result.basic });
    await expect(inTransaction((transaction) => readModel.readEntry(transaction, owner, { draftId: ids.activeDraft, entryId })))
      .rejects.toBeDefined();
  });

  it('reads shipped v1 bases and mixed historical slices without reviving tombstones or null README', async () => {
    // Frozen bytes from the shipped V1 empty-base and basic/ordering slice shapes.
    const base = JSON.parse('{"schemaVersion":1,"data":{"version":"1.0.0","displayName":"Before","summary":"Old","tags":[],"dependencies":{},"conflicts":{},"entries":{},"ordering":{"worldbookOrder":[],"regexOrder":[],"styleOrder":[]},"readme":"Before","styles":{},"assets":{}}}') as unknown;
    await replaceActiveDraftEnvelope(base, 1);
    await insertActiveDraftSliceEnvelope({ kind: 'basic', itemKey: '' }, JSON.parse('{"schemaVersion":1,"data":{"present":true,"value":{"version":"1.1.0","displayName":"After","summary":"Updated","tags":[]}}}') as unknown);
    await insertActiveDraftSliceEnvelope({ kind: 'readme', itemKey: '' }, encodeAuthoringDraftSliceForStorage({ kind: 'readme', itemKey: '' }, { present: true, value: null }).envelope);
    await insertActiveDraftSliceEnvelope({ kind: 'ordering', itemKey: '' }, JSON.parse('{"schemaVersion":1,"data":{"present":true,"value":{"worldbookOrder":[],"regexOrder":[],"styleOrder":[]}}}') as unknown);
    await insertActiveDraftSliceEnvelope({ kind: 'entry', itemKey: entryId }, encodeAuthoringDraftSliceForStorage({ kind: 'entry', itemKey: entryId }, { present: false }).envelope);
    await insertActiveDraftSliceEnvelope({ kind: 'style', itemKey: 'assets/deleted.css' }, encodeAuthoringDraftSliceForStorage({ kind: 'style', itemKey: 'assets/deleted.css' }, { present: false }).envelope);
    const result = await inTransaction(async (transaction) => ({
      dashboard: await readModel.readDashboard(transaction, owner),
      shell: await readModel.readEditorShell(transaction, owner, ids.activeDraft),
      basic: await readModel.readEditorBasic(transaction, owner, ids.activeDraft),
      readme: await readModel.readReadme(transaction, owner, ids.activeDraft),
      entries: await readModel.readEntryList(transaction, owner, ids.activeDraft),
      entry: await readModel.readEntry(transaction, owner, { draftId: ids.activeDraft, entryId }),
      styles: await readModel.readStyleList(transaction, owner, ids.activeDraft),
      style: await readModel.readStyle(transaction, owner, { draftId: ids.activeDraft, path: 'assets/deleted.css' }),
      presets: await readAuthoringOpeningPresets(transaction, owner, ids.activeDraft),
    }));
    expect(result.dashboard.packages.find(({ slug }) => slug === 'snow')).toMatchObject({ displayName: 'After', version: '1.1.0' });
    expect(result.shell).toMatchObject({ draft: { revision: 1, displayName: 'After' }, contentSummary: { entryCount: 0, styleCount: 0, hasReadme: false } });
    expect(result.basic).toMatchObject({ displayName: 'After', version: '1.1.0', revision: 1 });
    expect(result.readme).toMatchObject({ readme: null, byteLength: 0 });
    expect(result.entries?.entries).toEqual([]);
    expect(result.styles?.styles).toEqual([]);
    expect(result.entry).toBeNull();
    expect(result.style).toBeNull();
    expect(result.presets).toMatchObject({ openingPresets: {}, openingPresetOrder: [] });
    const page = await inTransaction((tx) => readAuthoringDashboardPage(tx, owner, {
      ...DEFAULT_AUTHORING_DASHBOARD_QUERY, query: 'after', limit: 1,
    }));
    expect(page.packages.map((item) => item.displayName)).toEqual(['After']);
    expect(page.pagination.totalCount).toBe(1);
    const oldName = await inTransaction((tx) => readAuthoringDashboardPage(tx, owner, {
      ...DEFAULT_AUTHORING_DASHBOARD_QUERY, query: 'Before', limit: 1,
    }));
    expect(oldName.pagination.totalCount).toBe(0);
  });

  it('does not fall back to base when the requested owning slice is corrupt or ahead of the Draft', async () => {
    const encoded = encodeAuthoringDraftForStorage(createValidationFixtureDraft());
    await replaceActiveDraftEnvelope(encoded.envelope, 1);
    const address = { kind: 'basic', itemKey: '' } as const;
    await insertActiveDraftSliceEnvelope(address, encodeAuthoringDraftSliceForStorage(address, {
      present: true, value: { version: '1.1.0', displayName: 'Edited', summary: '', tags: [] },
    }).envelope);
    await withReplicaFixtureWrites(database, () => database.query(`
      update workshop_authoring_draft_slices set value_hash = $1 where draft_id = $2 and kind = 'basic'
    `, ['f'.repeat(64), ids.activeDraft]));
    await expect(inTransaction((transaction) => readModel.readEditorBasic(transaction, owner, ids.activeDraft)))
      .rejects.toMatchObject({ code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED' });
    await expect(inTransaction((transaction) => readModel.readDashboard(transaction, owner)))
      .rejects.toMatchObject({ code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED' });
    await withReplicaFixtureWrites(database, () => database.query(`
      update workshop_authoring_draft_slices set draft_revision = 2 where draft_id = $1 and kind = 'basic'
    `, [ids.activeDraft]));
    await expect(inTransaction((transaction) => readModel.readEditorShell(transaction, owner, ids.activeDraft)))
      .rejects.toBeDefined();
  });

  it('keeps deleted base entries and styles absent and preserves selected-item navigation', async () => {
    const draft = createValidationFixtureDraft();
    await replaceActiveDraftEnvelope(encodeAuthoringDraftForStorage({
      ...draft,
      styles: { 'assets/deleted.css': 'before' },
      ordering: { ...draft.ordering, styleOrder: ['assets/deleted.css'] },
    }).envelope, 1);
    const ordering = { kind: 'ordering', itemKey: '' } as const;
    await insertActiveDraftSliceEnvelope(ordering, encodeAuthoringDraftSliceForStorage(ordering, {
      present: true, value: { contentVersion: dymodTestContentVersion, worldbookOrder: [], regexOrder: [], styleOrder: [], scriptOrder: [] },
    }).envelope);
    const entryAddress = { kind: 'entry', itemKey: entryId } as const;
    await insertActiveDraftSliceEnvelope(entryAddress, encodeAuthoringDraftSliceForStorage(entryAddress, { present: false }).envelope);
    const styleAddress = { kind: 'style', itemKey: 'assets/deleted.css' } as const;
    await insertActiveDraftSliceEnvelope(styleAddress, encodeAuthoringDraftSliceForStorage(styleAddress, { present: false }).envelope);
    const pages = await inTransaction(async (transaction) => ({
      shell: await readModel.readEditorShell(transaction, owner, ids.activeDraft),
      entries: await readModel.readEditorPageBundle(transaction, owner, ids.activeDraft, { section: 'entries', entryId }),
      styles: await readModel.readEditorPageBundle(transaction, owner, ids.activeDraft, { section: 'assets', path: 'assets/deleted.css' }),
    }));
    expect(pages.shell?.contentSummary).toMatchObject({ entryCount: 0, styleCount: 0 });
    expect(pages.entries?.entryList?.entries).toEqual([]);
    expect(pages.entries?.selectedEntry).toBeNull();
    expect(pages.styles?.styleList?.styles).toEqual([]);
    expect(pages.styles?.selectedStyle).toBeNull();
  });

  it('selects the first item by default and keeps an explicit missing item empty', async () => {
    const draft = createValidationFixtureDraft();
    await replaceActiveDraftEnvelope(encodeAuthoringDraftForStorage({
      ...draft,
      styles: { 'assets/theme.css': 'body {}' },
      ordering: { ...draft.ordering, styleOrder: ['assets/theme.css'] },
    }).envelope);
    const missingEntryId = `entry_${ids.asset}`;
    const result = await inTransaction(async (transaction) => ({
      defaultEntry: await readModel.readEditorPageBundle(transaction, owner, ids.activeDraft, { section: 'entries' }),
      missingEntry: await readModel.readEditorPageBundle(transaction, owner, ids.activeDraft, { section: 'entries', entryId: missingEntryId }),
      defaultStyle: await readModel.readEditorPageBundle(transaction, owner, ids.activeDraft, { section: 'assets' }),
      missingStyle: await readModel.readEditorPageBundle(transaction, owner, ids.activeDraft, { section: 'assets', path: 'assets/missing.css' }),
    }));
    expect(result.defaultEntry?.selectedEntry).toMatchObject({ entryId });
    expect(result.defaultStyle?.selectedStyle?.path).toBe('assets/theme.css');
    expect(result.missingEntry?.selectedEntry).toBeNull();
    expect(result.missingStyle?.selectedStyle).toBeNull();
  });

  it('selects an explicit cover or stable first image from the current Draft', async () => {
    await replaceActiveDraftAssets({
      [fallbackAssetId]: privateDraftAsset(
        'Fallback',
        'assets/fallback.webp',
        fallbackPrivateObjectId,
        '7'.repeat(64),
      ),
      [coverAssetId]: privateDraftAsset(
        'Cover',
        WORKSHOP_DYMOD_COVER_ASSET_PATH,
        coverPrivateObjectId,
        '9'.repeat(64),
      ),
    });

    let dashboard = await inTransaction(
      (transaction) => readModel.readDashboard(transaction, owner),
    );
    expect(dashboard.packages.find(({ slug }) => slug === 'snow')?.thumbnailPreview)
      .toEqual({
        kind: 'draft_asset',
        draftId: ids.activeDraft,
        assetId: coverAssetId,
        contentVersion: '9'.repeat(64),
      });

    await replaceActiveDraftAssets({
      [alternateAssetId]: privateDraftAsset(
        'Alternate',
        'assets/alternate.webp',
        alternatePrivateObjectId,
        '8'.repeat(64),
      ),
      [fallbackAssetId]: privateDraftAsset(
        'Fallback',
        'assets/fallback.webp',
        fallbackPrivateObjectId,
        '7'.repeat(64),
      ),
    });
    dashboard = await inTransaction(
      (transaction) => readModel.readDashboard(transaction, owner),
    );
    expect(dashboard.packages.find(({ slug }) => slug === 'snow')?.thumbnailPreview)
      .toEqual({
        kind: 'draft_asset',
        draftId: ids.activeDraft,
        assetId: fallbackAssetId,
        contentVersion: '7'.repeat(64),
      });

    await replaceActiveDraftAssets({});
    dashboard = await inTransaction(
      (transaction) => readModel.readDashboard(transaction, owner),
    );
    expect(dashboard.packages.find(({ slug }) => slug === 'snow')?.thumbnailPreview)
      .toBeNull();
  });

  it('uses immutable Submission content after freeze and ignores an invalid snapshot', async () => {
    await submitActiveWorkflowWithCover();

    let dashboard = await inTransaction(
      (transaction) => readModel.readDashboard(transaction, owner),
    );
    expect(dashboard.packages.find(({ slug }) => slug === 'snow')).toMatchObject({
      stage: 'awaiting_review',
      thumbnailPreview: {
        kind: 'draft_asset',
        draftId: ids.terminalDraft,
        assetId: coverAssetId,
      },
    });
    expect(JSON.stringify(dashboard)).not.toMatch(
      /privateObjectId|blobId|sha256|pathname/iu,
    );

    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_validation_runs set
          submission_candidate_envelope = '{"schemaVersion":1,"data":{}}'::jsonb
        where validation_run_id = $1
      `, [ids.validationRun]);
    });
    dashboard = await inTransaction(
      (transaction) => readModel.readDashboard(transaction, owner),
    );
    expect(dashboard.packages.find(({ slug }) => slug === 'snow')?.thumbnailPreview)
      .toBeNull();
  });

  it('renders a frozen card from its Submission when its unused Draft assets cannot decode', async () => {
    await submitActiveWorkflowWithCover();
    const address = { kind: 'assets', itemKey: '' } as const;
    await withReplicaFixtureWrites(database, async () => {
      await seedAuthoringDraftSlice(testDatabase, {
        draftId: ids.terminalDraft,
        address,
        envelope: encodeAuthoringDraftSliceForStorage(address, { present: true, value: {} }).envelope,
        draftRevision: 1,
      });
      await database.query(`
        update workshop_authoring_draft_slices set value_hash = $1 where draft_id = $2 and kind = 'assets'
      `, ['f'.repeat(64), ids.terminalDraft]);
    });

    const dashboard = await inTransaction(
      (transaction) => readModel.readDashboard(transaction, owner),
    );
    expect(dashboard.packages.find(({ slug }) => slug === 'snow')).toMatchObject({
      stage: 'awaiting_review',
      thumbnailPreview: { kind: 'draft_asset', draftId: ids.terminalDraft, assetId: coverAssetId },
    });
  });

  describe('a second editable card beside one whose Draft content cannot be read', () => {
    const rain = {
      package: '019b1022-8a8e-7a86-96e8-3d458ac3902e',
      workItem: '019b1022-8a8e-7a86-96e8-3d458ac3902f',
      draft: '019b1022-8a8e-7a86-96e8-3d458ac39030',
    } as const;
    const rainCover = privateDraftAsset('Rain cover', WORKSHOP_DYMOD_COVER_ASSET_PATH, coverPrivateObjectId, '9'.repeat(64));

    beforeEach(() => withReplicaFixtureWrites(database, async () => {
      await seedWorkshopPackage(testDatabase, {
        packageRecordId: rain.package, slug: 'rain', ownerProfileId: ids.owner, publisherId: ownerPublisherId,
      });
      await seedWorkshopVersionWorkflow(testDatabase, {
        workItemId: rain.workItem, packageRecordId: rain.package, createdByProfileId: ids.owner,
      });
      await insertDraft(rain.draft, rain.workItem, 'Rain', false);
      await storeAuthoringDraft(testDatabase, rain.draft, {
        ...createValidationFixtureDraft(), displayName: 'Rain', assets: { [coverAssetId]: rainCover },
      });
    }));

    const readPage = (actor: WorkshopActor, query: Partial<WorkshopAuthoringDashboardQueryV1> = {}) => inTransaction(
      (transaction) => readAuthoringDashboardPage(transaction, actor, { ...DEFAULT_AUTHORING_DASHBOARD_QUERY, ...query }),
    );

    it('drops only the thumbnail of a card whose Draft assets cannot decode', async () => {
      const healthyQueries: QueryLogEntry[] = [];
      const before = await inLoggedTransaction(database, healthyQueries, (transaction) => (
        readAuthoringDashboardPage(transaction, owner, { ...DEFAULT_AUTHORING_DASHBOARD_QUERY, sort: 'name' })
      ));
      await insertActiveDraftSliceEnvelope({ kind: 'assets', itemKey: '' }, {
        schemaVersion: 4, data: { present: true, value: null },
      });

      const queries: QueryLogEntry[] = [];
      const reportUnreadableCard = vi.fn();
      const page = await inLoggedTransaction(database, queries, (transaction) => (
        readAuthoringDashboardPage(
          transaction, owner, { ...DEFAULT_AUTHORING_DASHBOARD_QUERY, sort: 'name' }, { reportUnreadableCard },
        )
      ));
      expect(reportUnreadableCard).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED',
        cause: expect.objectContaining({ code: 'SLICE_REVISION_INVALID' }),
      }));
      // The bad section costs no extra reads: the cards keep their one bulk projection.
      expect(queries).toHaveLength(healthyQueries.length);
      expect(page.packages).toEqual([
        expect.objectContaining({
          slug: 'snow', thumbnailPreview: null, actions: [{ kind: 'edit', draftId: ids.activeDraft }],
        }),
        expect.objectContaining({
          slug: 'rain', thumbnailPreview: expect.objectContaining({ draftId: rain.draft, assetId: coverAssetId }),
        }),
      ]);
      expect({ usage: page.usage, counts: page.counts, pagination: page.pagination })
        .toEqual({ usage: before.usage, counts: before.counts, pagination: before.pagination });
      for (const [offset, slug] of [[0, 'snow'], [1, 'rain']] as const) {
        await expect(readPage(owner, { sort: 'name', limit: 1, offset })).resolves.toMatchObject({
          packages: [{ slug }], pagination: { totalCount: 2 },
        });
      }
      await expect(readPage(admin, { ownership: 'others', query: 'snow' }))
        .resolves.toMatchObject({ packages: [{ slug: 'snow', thumbnailPreview: null }] });
    });

    it('fails closed when a card name or the usage ledger cannot be verified', async () => {
      await insertActiveDraftSliceEnvelope({ kind: 'basic', itemKey: '' }, {
        schemaVersion: 4, data: { present: true, value: null },
      });
      await expect(readPage(owner)).rejects.toMatchObject({
        code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED', cause: expect.anything(),
      });
      await expect(readPage(owner, { query: 'rain' })).resolves.toMatchObject({ packages: [{ slug: 'rain' }] });

      await withReplicaFixtureWrites(database, () => database.query(
        'delete from workshop_profile_usage where profile_id = $1',
        [ids.owner],
      ));
      await expect(readPage(owner, { query: 'rain' }))
        .rejects.toMatchObject({ code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED' });
    });
  });

  it('reads frozen Submission card fields across shipped versions and rejects mismatched thumbnail sources', async () => {
    await submitActiveWorkflowWithCover();
    // Fixed fields from the shipped V1 Submission, independent of current encoders.
    const data = {
      package: {
        type: 'mod', id: `mod:${ownerPublisherId}.snow`, name: `${ownerPublisherId}.snow`,
        publisherId: ownerPublisherId, version: '1.0.0', displayName: 'Submitted Snow',
      },
      assets: {
        [coverAssetId]: {
          label: 'Submitted cover', path: WORKSHOP_DYMOD_COVER_ASSET_PATH, blobId: `sha256:${'9'.repeat(64)}`,
          source: {
            kind: 'draft_private', environment: 'preview', privateObjectId: coverPrivateObjectId,
            blobId: `sha256:${'9'.repeat(64)}`, sha256: '9'.repeat(64), mimeType: 'image/webp',
            normalizerVersion: 'static-lossless-webp-v3', width: 1600, height: 900, byteLength: 4096,
            blurDataURL: 'data:image/webp;base64,AAAA',
          },
        },
      },
      readme: { unrelatedInvalidBody: true },
    };
    const readThumbnail = async (envelope: unknown) => {
      await withReplicaFixtureWrites(database, () => database.query(`
        update workshop_validation_runs set submission_candidate_envelope = $1::jsonb
        where validation_run_id = $2
      `, [JSON.stringify(envelope), ids.validationRun]));
      const dashboard = await inTransaction((transaction) => readModel.readDashboard(transaction, owner));
      return dashboard.packages.find(({ slug }) => slug === 'snow')?.thumbnailPreview;
    };
    for (const schemaVersion of [1, 2]) {
      await expect(readThumbnail({ schemaVersion, data })).resolves.toMatchObject({ assetId: coverAssetId, contentVersion: '9'.repeat(64) });
    }
    for (const invalidData of [
      { ...data, package: { ...data.package, id: `mod:${ownerPublisherId}.other` } },
      { ...data, package: { ...data.package, version: '2.0.0' } },
      { ...data, package: { type: 'dlc', id: 'dlc:daoyuan.other', name: 'daoyuan.other', version: '1.0.0', displayName: 'Other' } },
      { ...data, assets: { invalid_asset_id: data.assets[coverAssetId] } },
      { ...data, assets: { [coverAssetId]: { ...data.assets[coverAssetId], blobId: 'invalid' } } },
    ]) {
      await expect(readThumbnail({ schemaVersion: 2, data: invalidData })).resolves.toBeNull();
    }
  });

  it('builds one card per accessible package with active-first workflow selection', async () => {
    const queries: QueryLogEntry[] = [];
    const dashboard = await inLoggedTransaction(
      database,
      queries,
      (transaction) => readModel.readDashboard(transaction, owner),
    );

    expect(dashboard.permissions).toEqual({ canCreateMod: true, canCreateDlc: false });
    expect(dashboard.usage).toMatchObject({
      unpublishedContentBytes: 4096,
      unpublishedPrivateBlobBytes: 8192,
      privateBlobReservedBytes: 1024,
      privateBlobUsedBytes: 9216,
    });
    expect(dashboard.counts).toEqual({
      ownedModCount: 2,
      modCount: 2,
      manageableDlcCount: 0,
      mutableDraftCount: 1,
      pendingReviewCount: 0,
      publishedPackageCount: 1,
    });
    expect(dashboard.packages).toHaveLength(1);
    expect(dashboard.packages.find(({ slug }) => slug === 'snow')).toMatchObject({
      displayName: 'Active',
      createdByProfileId: null,
      stage: 'draft',
      actions: [{ kind: 'edit', draftId: ids.activeDraft }],
    });
    const removedDashboard = await inTransaction((transaction) => readAuthoringDashboardPage(
      transaction, owner, { ...DEFAULT_AUTHORING_DASHBOARD_QUERY, stage: 'removed' },
    ));
    expect(removedDashboard.packages.find(({ slug }) => slug === 'removed')).toMatchObject({
      stage: 'removed',
      isReadOnly: true,
      actions: [],
    });
    const selectQueries = queries.filter(({ query }) => /^select\b/iu.test(query.trim()));
    expect(selectQueries.length).toBeLessThanOrEqual(4);
    const adminDashboard = await inTransaction(
      (transaction) => readModel.readDashboard(transaction, admin),
    );
    expect(adminDashboard.permissions.canCreateDlc).toBe(true);
    expect(adminDashboard.packages.map(({ packageType }) => packageType)).toEqual(['dlc']);
    expect(adminDashboard.counts.ownedModCount).toBe(0);
    expect(adminDashboard.packages.find(({ packageType }) => packageType === 'dlc')).toMatchObject({
      packageType: 'dlc',
      createdByProfileId: ids.admin,
    });
    expect(adminDashboard.packages[0]).not.toHaveProperty('discordSubjectKey');
    expect(adminDashboard.packages[0]).not.toHaveProperty('lastKnownDisplayName');

    await expect(inTransaction(
      (transaction) => readModel.readEditorShell(transaction, admin, ids.activeDraft),
    )).resolves.toMatchObject({
      package: { packageType: 'mod' },
      permissions: { canEdit: true, canDeletePackage: false },
    });
    await expect(inTransaction(
      (transaction) => readModel.readEditorShell(transaction, owner, ids.dlcDraft),
    )).resolves.toBeNull();
    await expect(inTransaction(
      (transaction) => readModel.readEditorShell(transaction, admin, ids.dlcDraft),
    )).resolves.toMatchObject({ package: { packageType: 'dlc' } });

    const bannedDashboard = await inTransaction(
      (transaction) => readModel.readDashboard(transaction, bannedOwner),
    );
    expect(bannedDashboard.packages.find(({ slug }) => slug === 'snow')).toMatchObject({
      isReadOnly: true,
      actions: [],
    });
    await expect(inTransaction(
      (transaction) => readModel.readEditorShell(
        transaction,
        bannedOwner,
        ids.activeDraft,
      ),
    )).resolves.toMatchObject({
      permissions: { canEdit: false, canSubmit: false, canDeletePackage: false },
    });

    await withReplicaFixtureWrites(database, async () => {
      await seedWorkshopValidationSnapshot(testDatabase, {
        snapshotId: ids.snapshot,
        packageRecordId: ids.package,
        workItemId: ids.activeWorkItem,
        draftId: ids.activeDraft,
        sourceDraftHash: 'a'.repeat(64),
        snapshotHash: 'a'.repeat(64),
        contentEnvelope: {
          schemaVersion: 1,
          data: {
            catalogHash: 'a'.repeat(64),
            trustedCatalog: { schemaVersion: 1, data: {} },
            assetSources: {},
          },
        },
        payloadBytes: 1,
        createdByProfileId: ids.owner,
      });
      await seedWorkshopValidationRun(testDatabase, {
        validationRunId: ids.newerValidation,
        snapshotId: ids.snapshot,
        rulesetVersion: 'authoring-read-v1',
        status: 'queued',
        createdByProfileId: ids.owner,
      });
    });
    await expect(inTransaction(
      (transaction) => readModel.readDashboard(transaction, owner),
    )).resolves.toMatchObject({
      packages: expect.arrayContaining([expect.objectContaining({
        slug: 'snow',
        stage: 'validating',
        actions: [
          {
            kind: 'validation',
            draftId: ids.activeDraft,
            validationRunId: ids.newerValidation,
          },
          { kind: 'edit', draftId: ids.activeDraft },
        ],
      })]),
    });

    const validating = { ...DEFAULT_AUTHORING_DASHBOARD_QUERY, stage: 'validating' as const };
    await expect(inTransaction((tx) => readAuthoringDashboardPage(tx, owner, validating)))
      .resolves.toMatchObject({ packages: [{ packageRecordId: ids.package }], pagination: { totalCount: 1 } });
    await withReplicaFixtureWrites(database, () => database.query(
      'update workshop_authoring_drafts set revision = revision + 1 where draft_id = $1', [ids.activeDraft],
    ));
    await expect(inTransaction((tx) => readAuthoringDashboardPage(tx, owner, validating)))
      .resolves.toMatchObject({ packages: [], pagination: { totalCount: 0 } });

    await withReplicaFixtureWrites(database, async () => {
      await database.query(
        'update workshop_authoring_drafts set frozen_at = statement_timestamp() where draft_id = $1',
        [ids.activeDraft],
      );
    });
    await expect(inTransaction(
      (transaction) => readModel.readDashboard(transaction, owner),
    )).rejects.toMatchObject({ code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED' });

    await withReplicaFixtureWrites(database, async () => {
      await database.query(
        'update workshop_authoring_drafts set frozen_at = null where draft_id = $1',
        [ids.activeDraft],
      );
      await database.query(
        'delete from workshop_package_releases where release_id = $1',
        [ids.removedRelease],
      );
    });
    await expect(inTransaction(
      (transaction) => readAuthoringDashboardPage(transaction, owner, { ...DEFAULT_AUTHORING_DASHBOARD_QUERY, stage: 'removed' }),
    )).rejects.toMatchObject({ code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED' });
  });

  it('projects the latest rejection excerpt onto rejected dashboard cards', async () => {
    const reason = '需要修改。'.repeat(100);
    const details = reviewDecisionDetailsCodec.encode({
      outcome: 'rejected',
      reason,
      feedback: [],
    });
    const detailsHash = canonicalJsonSha256(details);
    const lineageHash = 'f'.repeat(64);
    await withReplicaFixtureWrites(database, async () => {
      await removeActiveWorkflow();
      await insertRejectedSubmissionEvidence({
        detailsEnvelope: details,
        detailsHash,
        contentHash: lineageHash,
      });
    });

    const dashboard = await inTransaction(
      (transaction) => readModel.readDashboard(transaction, owner),
    );
    const rejectedCard = dashboard.packages.find(({ slug }) => slug === 'snow');
    expect(rejectedCard).toMatchObject({
      stage: 'rejected',
      actions: [{ kind: 'revise', submissionId: ids.submission }],
      latestRejection: { decidedAt: '2026-07-19T02:30:00.000Z' },
    });
    const excerpt = rejectedCard?.latestRejection?.reasonExcerpt ?? '';
    expect(Array.from(excerpt)).toHaveLength(280);
    expect(reason.startsWith(excerpt)).toBe(true);
    const removed = await inTransaction((transaction) => readAuthoringDashboardPage(
      transaction, owner, { ...DEFAULT_AUTHORING_DASHBOARD_QUERY, stage: 'removed' },
    ));
    expect(removed.packages.find(({ slug }) => slug === 'removed')?.latestRejection).toBeNull();
  });

  describe('editor sections of a validated Draft', () => {
    const finding = {
      source: 'validation' as const,
      ruleId: 'test.rule',
      ruleVersion: '1',
      code: 'test_error',
      severity: 'error' as const,
      message: 'Fix the package summary',
      locator: { area: 'package' as const, target: { kind: 'package' as const } },
      relatedLocators: [],
    };
    const draft = authoringDraftDataSchema.parse({
      ...createValidationFixtureDraft(),
      ordering: { ...emptyOrdering, worldbookOrder: [entryId], styleOrder: ['assets/theme.css'] },
      readme: '# Snow\n',
      styles: { 'assets/theme.css': '.snow { color: white; }\n' },
      assets: {
        [assetId]: {
          label: 'Snow portrait',
          path: 'assets/snow.webp',
          blobId: assetBlobId,
          source: { kind: 'draft_private', privateObjectId: ids.privateObject, blobId: assetBlobId },
        },
      },
    });
    const encoded = encodeAuthoringDraftForStorage(draft);
    const trustedCatalog = trustedCatalogSnapshotCodec.encode(createTrustedCatalogFixture());
    const snapshot = storedValidationSnapshotDataSchema.parse({
      packageRecordId: ids.package,
      packageId: `mod:${ownerPublisherId}.snow`,
      packageType: 'mod',
      workItemId: ids.activeWorkItem,
      draftId: ids.activeDraft,
      revision: 7,
      sourceDraftHash: encoded.contentHash,
      baseRelease: null,
      draft: encoded.envelope,
      assetSources: {
        [assetId]: {
          kind: 'draft_private',
          environment: 'preview',
          privateObjectId: ids.privateObject,
          blobId: assetBlobId,
          sha256: assetSha256,
          mimeType: 'image/webp',
          normalizerVersion: 'static-lossless-webp-v3',
          width: 64,
          height: 96,
          byteLength: 4096,
          blurDataURL: 'data:image/webp;base64,AAAA',
        },
      },
      catalogHash: canonicalJsonSha256(trustedCatalog),
      trustedCatalog,
    });
    const encodedSnapshot = encodeValidationSnapshotFixture(snapshot);
    const reportLineage = {
      validationRunId: ids.validationRun,
      snapshotId: ids.snapshot,
      draftId: ids.activeDraft,
      revision: 7,
      sourceDraftHash: encoded.contentHash,
      snapshotHash: encodedSnapshot.snapshotHash,
      catalogHash: snapshot.catalogHash,
      rulesetVersion: 'authoring-read-v1',
    };
    const blockedReportData = {
      ...reportLineage,
      status: 'completed' as const,
      findings: [finding],
      summary: { errorCount: 1, warningCount: 0, infoCount: 0, gate: 'blocked' as const },
    };
    const passedReportData = {
      ...reportLineage,
      status: 'completed' as const,
      findings: [],
      summary: { errorCount: 0, warningCount: 0, infoCount: 0, gate: 'passed' as const },
    };
    const failedReport = encodeValidationExecutionReport({
      ...reportLineage,
      status: 'failed',
      failure: {
        code: 'rule_execution_failed',
        message: 'A validation rule failed safely.',
        retryable: true,
        failedRuleId: 'test.rule',
      },
    });

    beforeEach(async () => {
      const encodedReport = encodeValidationExecutionReport(blockedReportData);
      await withReplicaFixtureWrites(database, async () => {
        await storeAuthoringDraft(testDatabase, ids.activeDraft, draft, {
          revision: 7, updatedAt: new Date('2026-07-19T04:00:00Z'),
        });
        await seedRows(testDatabase, workshopPackageAssetIdentities, {
          assetId: ids.asset, packageRecordId: ids.package,
        });
        await seedPrivateImageObject(testDatabase, {
          privateObjectId: ids.privateObject,
          sourceUploadIntentId: ids.sourceIntent,
          ownerProfileId: ids.owner,
          packageRecordId: ids.package,
          pathname: `packages/${ids.package}/drafts/${ids.activeDraft}/assets/${ids.privateObject}/${assetSha256}.webp`,
          blobUrl: 'https://private.example/snow.webp',
          sha256: assetSha256,
          width: 64,
          height: 96,
          byteLength: 4096,
          referenceCount: 1,
          mutableReferenceCount: 1,
        });
        await seedRows(testDatabase, workshopDraftPrivateImageReferences, {
          draftId: ids.activeDraft, assetId: ids.asset, privateObjectId: ids.privateObject, packageRecordId: ids.package,
        });
        await seedWorkshopValidationSnapshot(testDatabase, {
          snapshotId: ids.snapshot,
          packageRecordId: ids.package,
          workItemId: ids.activeWorkItem,
          draftId: ids.activeDraft,
          revision: 7,
          sourceDraftHash: encoded.contentHash,
          snapshotHash: encodedSnapshot.snapshotHash,
          contentEnvelope: encodedSnapshot.envelope,
          payloadBytes: Buffer.byteLength(encodedSnapshot.canonicalJson, 'utf8'),
          createdByProfileId: ids.owner,
        });
        await seedWorkshopValidationRun(testDatabase, {
          validationRunId: ids.validationRun,
          snapshotId: ids.snapshot,
          rulesetVersion: 'authoring-read-v1',
          reportEnvelope: encodedReport.envelope,
          reportHash: encodedReport.reportHash,
          errorCount: 1,
          createdByProfileId: ids.owner,
          createdAt: new Date('2026-07-19T02:00:00Z'),
          deadlineAt: new Date('2026-07-19T02:01:00Z'),
          startedAt: new Date('2026-07-19T02:00:00Z'),
          completedAt: new Date('2026-07-19T02:00:01Z'),
          updatedAt: new Date('2026-07-19T02:00:01Z'),
        });
      });
    });

    function readShell(model = readModel) {
      return inTransaction((transaction) => model.readEditorShell(transaction, owner, ids.activeDraft));
    }

    /**
     * Reads a shell whose validation evidence cannot be verified, checks that
     * it shows its content without that evidence, and returns the one failure
     * it reported.
     */
    async function readUnavailableShell(options: Partial<AuthoringEditorQueryOptions> = {}) {
      const reported: unknown[] = [];
      const shell = await readShell(createReadModel({
        ...editorQueryOptions,
        ...options,
        reportValidationUnavailable: (error) => { reported.push(error); },
      }));
      expect(shell).toMatchObject({
        draft: { draftId: ids.activeDraft },
        validation: null,
        validationUnavailable: true,
      });
      expect(reported).toHaveLength(1);
      return reported[0];
    }

    function readFindings(offset = 0, model = readModel) {
      return inTransaction((transaction) => (
        model.readValidationFindings(transaction, owner, { draftId: ids.activeDraft, offset })
      ));
    }

    /** Reads one findings page and measures the bytes its selects return. */
    async function readLoggedFindings(offset: number, model = readModel) {
      const queries: QueryLogEntry[] = [];
      const page = await inLoggedTransaction(database, queries, (transaction) => (
        model.readValidationFindings(transaction, owner, { draftId: ids.activeDraft, offset })
      ));
      const statementBytes: number[] = [];
      for (const query of queries.filter(({ query }) => /^select\b/iu.test(query.trim()))) {
        const result = await database.query(query.query, [...query.params]);
        statementBytes.push(Buffer.byteLength(JSON.stringify(result.rows)));
      }
      return {
        page,
        wireBytes: statementBytes.reduce((total, bytes) => total + bytes, 0),
        // Only the complete 1 MiB report envelope returns this much from one select.
        completeReportReads: statementBytes.filter((bytes) => bytes > 1024 * 1024).length,
      };
    }

    function readSections() {
      return inTransaction(async (transaction) => ({
        basic: await readModel.readEditorBasic(transaction, owner, ids.activeDraft),
        relations: await readModel.readEditorRelations(transaction, owner, ids.activeDraft),
        entryList: await readModel.readEntryList(transaction, owner, ids.activeDraft),
        entry: await readModel.readEntry(transaction, owner, { draftId: ids.activeDraft, entryId }),
        readme: await readModel.readReadme(transaction, owner, ids.activeDraft),
        styleList: await readModel.readStyleList(transaction, owner, ids.activeDraft),
        style: await readModel.readStyle(transaction, owner, {
          draftId: ids.activeDraft, path: 'assets/theme.css',
        }),
        assets: await readModel.readAssets(transaction, owner, ids.activeDraft),
      }));
    }

    function updateValidationRun(
      columns: Partial<typeof workshopValidationRuns.$inferInsert>,
    ): Promise<void> {
      return withReplicaFixtureWrites(database, () => testDatabase.execute(async (db) => {
        await db.update(workshopValidationRuns).set(columns)
          .where(eq(workshopValidationRuns.validationRunId, ids.validationRun));
      }));
    }

    function storeReport(report: Readonly<{ envelope: unknown; reportHash: string }>, columns = {}) {
      return updateValidationRun({ reportEnvelope: report.envelope, reportHash: report.reportHash, ...columns });
    }

    /** Stores a report envelope as is, leaving the run's hash and counts. */
    function replaceReportData(data: unknown) {
      return updateValidationRun({ reportEnvelope: { schemaVersion: 1, data } });
    }

    function storeFailedReport(report = failedReport) {
      return storeReport(report, {
        status: 'failed',
        errorCount: null,
        warningCount: null,
        infoCount: null,
        submissionCandidateEnvelope: null,
        submissionContentHash: null,
        submissionPayloadBytes: null,
      });
    }

    /** A passed report from the previous ruleset with its submission candidate. */
    async function storePassedOldRulesetReport() {
      const submissionCandidate = encodeSubmissionCandidate(snapshot);
      if (submissionCandidate === null) throw new Error('Expected a valid submission candidate');
      await storeReport(encodeValidationExecutionReport(passedReportData), {
        errorCount: 0,
        warningCount: 0,
        infoCount: 0,
        submissionCandidateEnvelope: submissionCandidate.envelope,
        submissionContentHash: submissionCandidate.contentHash,
        submissionPayloadBytes: submissionCandidate.payloadBytes,
      });
      return submissionCandidate;
    }

    function editDraftAfterValidation() {
      return withReplicaFixtureWrites(database, () => storeAuthoringDraft(testDatabase, ids.activeDraft, {
        ...draft,
        summary: 'Edited after the latest validation run.',
      }, { revision: 8, updatedAt: new Date('2026-07-19T05:00:00Z') }));
    }

    it('reads the shell through projected snapshot envelopes', async () => {
      const shellQueries: QueryLogEntry[] = [];
      const shell = await inLoggedTransaction(
        database,
        shellQueries,
        (transaction) => readModel.readEditorShell(transaction, owner, ids.activeDraft),
      );
      // The editor asserts snapshot lineage without transferring the sealed
      // snapshot: every reference to the envelope column is a JSON path projection.
      expectValidationSnapshotEnvelopesAreProjected(shellQueries);
      expect(shell).toMatchObject({
        draft: {
          draftId: ids.activeDraft,
          revision: 7,
          displayName: 'Snow',
          frozen: false,
        },
        contentSummary: { entryCount: 1, assetCount: 1, styleCount: 1, hasReadme: true },
        validation: { status: 'completed', summary: { errorCount: 1, gate: 'blocked' } },
        permissions: { canEdit: true, canSubmit: true },
      });
    });

    it('reads each editor section', async () => {
      await expect(readSections()).resolves.toMatchObject({
        basic: { displayName: 'Snow', revision: 7 },
        relations: { dependencies: { 'daoyuan.core': '^5.2.0' } },
        entryList: { entries: [{ entryId, type: 'worldbook' }] },
        entry: { entryId, entry: { type: 'worldbook' } },
        readme: { readme: '# Snow\n' },
        styleList: { styles: [{ path: 'assets/theme.css', order: 0 }] },
        style: { content: '.snow { color: white; }\n' },
      });
    });

    it('reads private assets without storage identities in at most three selects', async () => {
      const assetQueries: QueryLogEntry[] = [];
      const assets = await inLoggedTransaction(database, assetQueries, (transaction) => (
        readModel.readAssets(transaction, owner, ids.activeDraft)
      ));
      expect(assets).toMatchObject({
        assets: [{
          assetId,
          source: 'draft_private',
          width: 64,
          height: 96,
          byteLength: 4096,
          previewTarget: {
            kind: 'draft_asset',
            draftId: ids.activeDraft,
            assetId,
            contentVersion: assetSha256,
          },
        }],
      });
      expect(JSON.stringify(assets)).not.toMatch(/privateObjectId|blobId|sha256|pathname|blob_url/iu);
      const assetSelectQueries = assetQueries.filter(({ query }) => /^select\b/iu.test(query.trim()));
      expect(assetSelectQueries.length).toBeLessThanOrEqual(3);
      expect(assetSelectQueries.filter(({ query }) => (
        query.includes('workshop_authoring_draft_slices')
      )).length).toBeLessThanOrEqual(1);
    });

    async function readBasicPage(actor: WorkshopActor) {
      const queries: QueryLogEntry[] = [];
      const page = await inLoggedTransaction(database, queries, (transaction) => (
        readModel.readEditorPageBundle(transaction, actor, ids.activeDraft, { section: 'basic' })
      ));
      return { page, queries };
    }

    describe('with a cover beside an unrelated image', () => {
      const cover = {
        assetId: 'asset_019b1022-8a8e-7a86-96e8-3d458ac39028',
        privateObjectId: '019b1022-8a8e-7a86-96e8-3d458ac39029',
        sourceIntent: '019b1022-8a8e-7a86-96e8-3d458ac3902a',
        sha256: 'e'.repeat(64),
      } as const;

      beforeEach(async () => {
        await withReplicaFixtureWrites(database, async () => {
          await storeAuthoringDraft(testDatabase, ids.activeDraft, {
            ...draft,
            assets: {
              ...draft.assets,
              [cover.assetId]: {
                label: 'Cover',
                path: WORKSHOP_DYMOD_COVER_ASSET_PATH,
                blobId: `sha256:${cover.sha256}`,
                source: {
                  kind: 'draft_private',
                  privateObjectId: cover.privateObjectId,
                  blobId: `sha256:${cover.sha256}`,
                },
              },
            },
          }, { revision: 7, updatedAt: new Date('2026-07-19T04:00:00Z') });
          await seedPrivateImageObject(testDatabase, {
            privateObjectId: cover.privateObjectId,
            sourceUploadIntentId: cover.sourceIntent,
            ownerProfileId: ids.owner,
            packageRecordId: ids.package,
            pathname: `packages/${ids.package}/drafts/${ids.activeDraft}/assets/${cover.privateObjectId}/${cover.sha256}.webp`,
            blobUrl: 'https://private.example/cover.webp',
            sha256: cover.sha256,
            width: 1600,
            height: 900,
            byteLength: 8192,
            referenceCount: 1,
            mutableReferenceCount: 1,
          });
          await seedRows(testDatabase, workshopDraftPrivateImageReferences, {
            draftId: ids.activeDraft,
            assetId: cover.assetId.slice('asset_'.length),
            privateObjectId: cover.privateObjectId,
            packageRecordId: ids.package,
          });
        });
      });

      it('reads every image for the editable page and only the verified cover when read-only', async () => {
        const editable = await readBasicPage(owner);
        expect(editable.page).toMatchObject({ editable: true });
        expect(editable.page?.assets?.assets.map(({ assetId: id }) => id).sort())
          .toEqual([assetId, cover.assetId].sort());

        const readOnly = await readBasicPage(bannedOwner);
        expect(readOnly.page).toMatchObject({ editable: false });
        expect(readOnly.page?.assets?.assets).toEqual([
          editable.page?.assets?.assets.find(({ assetId: id }) => id === cover.assetId),
        ]);
        expect(readOnly.queries.some(({ params }) => params.includes(ids.privateObject))).toBe(false);
      });

      it('keeps the read-only cover binding verified', async () => {
        await withReplicaFixtureWrites(database, () => testDatabase.execute((db) => (
          db.delete(workshopDraftPrivateImageReferences)
            .where(eq(workshopDraftPrivateImageReferences.privateObjectId, cover.privateObjectId))
        )));

        await expect(readBasicPage(bannedOwner)).rejects
          .toMatchObject({ code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED' });
      });
    });

    it('reads no image for a read-only page without a cover', async () => {
      const { page, queries } = await readBasicPage(bannedOwner);

      expect(page).toMatchObject({ editable: false, assets: { assets: [] } });
      expect(queries.some(({ params }) => params.includes(ids.privateObject))).toBe(false);
    });

    it('bundles the basic page from its section reads with at most one Draft content load', async () => {
      const sections = await readSections();
      const bundleQueries: QueryLogEntry[] = [];
      const bundle = await inLoggedTransaction(database, bundleQueries, (transaction) => (
        readModel.readEditorPageBundle(transaction, owner, ids.activeDraft, { section: 'basic' })
      ));
      expect(bundle).toMatchObject({ packageId: `mod:${ownerPublisherId}.snow`, editable: true });
      expect(bundle?.basic).toEqual(sections.basic);
      expect(bundle?.assets).toEqual(sections.assets);
      expect(bundleQueries.filter(({ query }) => (
        query.includes('"workshop_authoring_drafts"."content_envelope"')
      )).length).toBeLessThanOrEqual(1);
    });

    it('bundles each leaf page from its section reads', async () => {
      const sections = await readSections();
      const leafPages = await inTransaction(async (transaction) => ({
        relations: await readModel.readEditorPageBundle(transaction, owner, ids.activeDraft, { section: 'relations' }),
        entries: await readModel.readEditorPageBundle(transaction, owner, ids.activeDraft, { section: 'entries', entryId }),
        readme: await readModel.readEditorPageBundle(transaction, owner, ids.activeDraft, { section: 'readme' }),
        styles: await readModel.readEditorPageBundle(transaction, owner, ids.activeDraft, { section: 'assets', path: 'assets/theme.css' }),
      }));
      expect(leafPages.relations?.relations).toEqual(sections.relations);
      expect(leafPages.entries?.entryList).toEqual(sections.entryList);
      expect(leafPages.entries?.selectedEntry).toEqual(sections.entry);
      expect(leafPages.readme?.readme).toEqual(sections.readme);
      expect(leafPages.styles?.styleList).toEqual(sections.styleList);
      expect(leafPages.styles?.selectedStyle).toEqual(sections.style);
      expect(leafPages.entries?.assets).toEqual(sections.assets);
      expect(leafPages.relations).not.toHaveProperty('assets');
    });

    it('pages the validation findings', async () => {
      await expect(readFindings()).resolves.toMatchObject({ total: 1, findings: [finding], nextOffset: null });
    });

    it('reads findings but rejects the shell when the Draft summary is unreadable', async () => {
      const unreadableSummary = { ...encoded.envelope, data: { ...encoded.envelope.data, readme: { invalid: true } } };
      await withReplicaFixtureWrites(database, () => testDatabase.execute(async (db) => {
        await db.update(workshopAuthoringDrafts).set({ contentEnvelope: unreadableSummary })
          .where(eq(workshopAuthoringDrafts.draftId, ids.activeDraft));
      }));

      await expect(readFindings()).resolves.toMatchObject({ total: 1, findings: [finding] });
      await expect(readShell()).rejects.toBeDefined();
    });

    describe('with a report over 1 MiB', () => {
      const largeReportData = {
        ...blockedReportData,
        findings: Array.from({ length: 1024 }, () => ({ ...finding, message: 'x'.repeat(1000) })),
        summary: { ...blockedReportData.summary, errorCount: 1024 },
      };

      beforeEach(async () => {
        const largeReport = encodeValidationExecutionReport(largeReportData);
        expect(Buffer.byteLength(largeReport.canonicalJson)).toBeGreaterThan(1024 * 1024);
        await storeReport(largeReport, { errorCount: 1024 });
      });

      it('reads the shell status with under 4096 wire bytes', async () => {
        const statusQueries: QueryLogEntry[] = [];
        const shell = await inLoggedTransaction(database, statusQueries, (transaction) => (
          readModel.readEditorShell(transaction, owner, ids.activeDraft)
        ));
        expect(shell?.validation).toMatchObject({ status: 'completed', summary: largeReportData.summary });
        let statusWireBytes = 0;
        for (const query of statusQueries.filter(({ query }) => /^select\b/iu.test(query.trim()))) {
          const result = await database.query(query.query, [...query.params]);
          statusWireBytes += Buffer.byteLength(JSON.stringify(result.rows));
        }
        expect(statusWireBytes).toBeGreaterThan(0);
        expect(statusWireBytes).toBeLessThan(4096);
      });

      it('reads the shell without decoding findings, which fail closed when invalid', async () => {
        const shell = await readShell();
        await replaceReportData({ ...largeReportData, findings: [{ unrelatedInvalidFinding: true }] });

        await expect(readShell()).resolves.toEqual(shell);
        await expect(readFindings()).rejects.toMatchObject({ code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED' });
      });

      it('verifies the report once while paging every finding', async () => {
        const cachedModel = createReadModel({
          ...editorQueryOptions,
          verifiedReports: createVerifiedValidationReportCache(),
        });
        const pages = [];
        for (let offset: number | null = 0; offset !== null;) {
          const read = await readLoggedFindings(offset, cachedModel);
          pages.push(read);
          offset = read.page?.nextOffset ?? null;
        }

        expect(pages.map(({ page }) => page?.findings.length)).toEqual([...Array(10).fill(100), 24]);
        expect(pages.flatMap(({ page }) => page?.findings ?? [])).toEqual(largeReportData.findings);
        expect(pages.at(-1)?.page).toMatchObject({ total: 1024, nextOffset: null });
        expect(pages.map(({ completeReportReads }) => completeReportReads)).toEqual([1, ...Array(10).fill(0)]);
        expect(pages[0]!.wireBytes).toBeGreaterThan(1024 * 1024);
        for (const { wireBytes } of pages.slice(1)) expect(wireBytes).toBeLessThan(4096);
      });

      it('verifies the complete report on every page without a cache', async () => {
        const first = await readLoggedFindings(0);
        const last = await readLoggedFindings(1000);

        expect(first.page).toMatchObject({ total: 1024, nextOffset: 100 });
        expect(last.page?.findings).toHaveLength(24);
        expect([first.completeReportReads, last.completeReportReads]).toEqual([1, 1]);
      });

      it('returns an empty last page at or past the end', async () => {
        for (const offset of [1024, 5000]) {
          await expect(readFindings(offset)).resolves.toEqual({
            validationRunId: ids.validationRun, findings: [], total: 1024, nextOffset: null,
          });
        }
      });

      it('reads a changed report instead of the one it verified before', async () => {
        const cachedModel = createReadModel({
          ...editorQueryOptions,
          verifiedReports: createVerifiedValidationReportCache(),
        });
        await expect(readFindings(0, cachedModel)).resolves.toMatchObject({ total: 1024 });
        await storeReport(encodeValidationExecutionReport(blockedReportData), { errorCount: 1 });

        await expect(readFindings(0, cachedModel)).resolves.toEqual({
          validationRunId: ids.validationRun, findings: [finding], total: 1, nextOffset: null,
        });
      });

      it('rejects findings whose bytes do not match the report hash, and keeps rejecting them', async () => {
        const cache = createVerifiedValidationReportCache();
        const cachedModel = createReadModel({ ...editorQueryOptions, verifiedReports: cache });
        await replaceReportData({ ...largeReportData, findings: largeReportData.findings.slice(1) });

        for (let attempt = 0; attempt < 2; attempt += 1) {
          await expect(readFindings(0, cachedModel))
            .rejects.toMatchObject({ code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED' });
        }
      });

      it('still checks run lineage before serving a verified report', async () => {
        const cachedModel = createReadModel({
          ...editorQueryOptions,
          verifiedReports: createVerifiedValidationReportCache(),
        });
        await expect(readFindings(0, cachedModel)).resolves.toMatchObject({ total: 1024 });
        await updateValidationRun({ errorCount: 1023 });

        await expect(readFindings(0, cachedModel))
          .rejects.toMatchObject({ code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED' });
      });

      it.each([
        ['a gate', { ...largeReportData, summary: { ...largeReportData.summary, gate: 'passed' } }],
        ['an error count', { ...largeReportData, summary: { ...largeReportData.summary, errorCount: 1023 } }],
        ['a Draft', { ...largeReportData, draftId: ids.removedDraft }],
      ])('shows validation unavailable when the report states %s its run does not', async (_mismatch, invalidMetadata) => {
        await replaceReportData(invalidMetadata);

        await expect(readUnavailableShell())
          .resolves.toMatchObject({ code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED' });
      });
    });

    it('marks a passed report from an older ruleset stale', async () => {
      await storePassedOldRulesetReport();

      await expect(readShell()).resolves.toMatchObject({
        validation: {
          status: 'completed',
          matchesDraftRevision: true,
          staleReasons: ['ruleset_changed'],
          isStale: true,
          canSubmit: false,
        },
        validationUnavailable: false,
      });
    });

    /** Submits the Draft on its passed run, beneath a newer run no submission is bound to. */
    async function submitBeneathNewerRun() {
      const submissionCandidate = await storePassedOldRulesetReport();
      const newerUnboundReport = encodeValidationExecutionReport({
        ...reportLineage,
        validationRunId: ids.newerValidation,
        rulesetVersion: 'authoring-read-v2',
        status: 'failed',
        failure: {
          code: 'rule_execution_failed',
          message: 'This newer run is intentionally not bound to the submission.',
          retryable: false,
        },
      });
      const later = sql`statement_timestamp() + interval '1 second'`;
      await withReplicaFixtureWrites(database, async () => {
        await seedWorkshopValidationRun(testDatabase, {
          validationRunId: ids.newerValidation,
          snapshotId: ids.snapshot,
          rulesetVersion: 'authoring-read-v2',
          status: 'failed',
          reportEnvelope: newerUnboundReport.envelope,
          reportHash: newerUnboundReport.reportHash,
          createdByProfileId: ids.owner,
          createdAt: later,
          startedAt: later,
          completedAt: later,
          updatedAt: later,
        });
        await seedWorkshopSubmission(testDatabase, {
          submissionId: ids.submission,
          packageRecordId: ids.package,
          packageId: `mod:${ownerPublisherId}.snow`,
          workItemId: ids.activeWorkItem,
          validationRunId: ids.validationRun,
          contentHash: submissionCandidate.contentHash,
          reviewQueueSummaryEnvelope,
          version: '1.0.0',
          submittedByProfileId: ids.owner,
          submittedAt: sql`statement_timestamp()`,
        });
        await database.query(`
          update workshop_package_version_workflows
          set status = 'awaiting_review' where work_item_id = $1
        `, [ids.activeWorkItem]);
        await database.query(`
          update workshop_authoring_drafts
          set frozen_at = statement_timestamp() where draft_id = $1
        `, [ids.activeDraft]);
      });
    }

    it('reads submitted evidence without the current catalog or a newer unbound run', async () => {
      await submitBeneathNewerRun();
      const historicalReadModel = createReadModel({
        validationCatalog: {
          readCurrent: async () => {
            throw new Error('Historical evidence must not read the current catalog');
          },
        },
      });

      await expect(readShell(historicalReadModel)).resolves.toMatchObject({
        stage: 'awaiting_review',
        validation: {
          purpose: 'submission_evidence',
          validationRunId: ids.validationRun,
          status: 'completed',
          staleReasons: [],
          isStale: false,
          canSubmit: false,
        },
      });
    });

    it.each([
      ['Draft', async () => {}, 'draft_id', ids.activeDraft],
      ['submitted Draft', submitBeneathNewerRun, 'validation_run_id', ids.validationRun],
    ] as const)('ranks only the runs and publication attempts of one %s', async (_state, arrange, runColumn, runScope) => {
      await arrange();
      const queries: QueryLogEntry[] = [];
      await inLoggedTransaction(database, queries, (transaction) => (
        readModel.readEditorShell(transaction, owner, ids.activeDraft)
      ));

      // PostgreSQL ranks a window's whole input before the outer joins choose from it.
      const [evidence] = queries.filter(({ query }) => query.includes('"latest_publication_attempts"'));
      const scopeOf = (pattern: RegExp) => evidence!.params[Number(pattern.exec(evidence!.query)?.[1]) - 1];
      expect(scopeOf(new RegExp(`"${runColumn}" = \\$(\\d+)\\) "authoring_latest_validation_runs"`, 'u'))).toBe(runScope);
      expect(scopeOf(/"package_record_id" in \(\$(\d+)\)\)\) "latest_publication_attempts"/u)).toBe(ids.package);
    });

    it('marks an older-ruleset report stale for a changed catalog too', async () => {
      await storePassedOldRulesetReport();
      const changedCatalogReadModel = createReadModel({
        validationCatalog: createStaticWorkshopValidationCatalogPort({
          ...createTrustedCatalogFixture(),
          cardManifests: createTrustedCatalogFixture().cardManifests.map((manifest) => ({
            ...manifest,
            cardManifestHash: `sha256:${'b'.repeat(64)}`,
          })),
        }),
      });

      await expect(readShell(changedCatalogReadModel)).resolves.toMatchObject({
        validation: {
          staleReasons: ['ruleset_changed', 'catalog_changed'],
          isStale: true,
          canSubmit: false,
        },
      });
    });

    it('reports a validation of an earlier Draft revision', async () => {
      await editDraftAfterValidation();

      await expect(readShell()).resolves.toMatchObject({
        draft: { revision: 8 },
        validation: {
          status: 'completed',
          revision: 7,
          matchesDraftRevision: false,
        },
      });
    });

    it('reads a failed validation run with its failed rule', async () => {
      await storeFailedReport();

      await expect(readShell()).resolves.toMatchObject({
        validation: {
          status: 'failed',
          failure: { failedRuleId: 'test.rule' },
        },
      });
    });

    it('shows validation unavailable for an undecodable report', async () => {
      await replaceReportData({});

      await expect(readUnavailableShell()).resolves.toMatchObject({
        code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED', cause: expect.any(Error),
      });
    });

    it('shows validation unavailable when the snapshot lineage disagrees with its run', async () => {
      await withReplicaFixtureWrites(database, () => database.query(`
        update workshop_validation_snapshots
        set content_envelope = jsonb_set(content_envelope, '{data,revision}', 'null')
        where snapshot_id = $1
      `, [ids.snapshot]));

      await expect(readUnavailableShell()).resolves.toMatchObject({
        code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED',
        cause: { code: 'SNAPSHOT_LINEAGE_MISMATCH' },
      });
    });

    it('shows validation unavailable and stops findings, but no leaf page, while the current catalog is unavailable', async () => {
      const catalogFailure = new Error('The current trusted catalog is unavailable');
      const validationCatalog: AuthoringEditorQueryOptions['validationCatalog'] = {
        readCurrent: async () => { throw catalogFailure; },
      };
      const unavailable = createReadModel({ validationCatalog });

      await expect(readUnavailableShell({ validationCatalog })).resolves.toBe(catalogFailure);
      await expect(readFindings(0, unavailable)).rejects.toBe(catalogFailure);
      const pages = await inTransaction(async (transaction) => Promise.all((
        ['basic', 'relations', 'entries', 'readme', 'assets', 'opening-presets'] as const
      ).map((section) => unavailable.readEditorPageBundle(transaction, owner, ids.activeDraft, { section }))));
      expect(pages.map((page) => page?.section))
        .toEqual(['basic', 'relations', 'entries', 'readme', 'assets', 'opening-presets']);
      expect(pages.every((page) => page?.editable === true)).toBe(true);
    });

    it('fails closed when a failed catalog statement aborted the transaction', async () => {
      const reported: unknown[] = [];
      const model = createReadModel({
        validationCatalog: {
          readCurrent: async (transaction) => {
            await transaction.execute(sql`select 1 / 0`);
            throw new Error('unreachable');
          },
        },
        reportValidationUnavailable: (error) => { reported.push(error); },
      });

      await expect(readShell(model)).rejects.toMatchObject({ cause: { code: '22012' } });
      expect(reported).toEqual([]);
    });

    it('shows validation unavailable for a report of another catalog while sections stay readable', async () => {
      await editDraftAfterValidation();
      await storeFailedReport(encodeValidationExecutionReport({
        ...failedReport.envelope.data,
        catalogHash: 'a'.repeat(64),
      }));

      await expect(readUnavailableShell())
        .resolves.toMatchObject({ code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED' });
      await expect(inTransaction(
        (transaction) => readModel.readEditorBasic(transaction, owner, ids.activeDraft),
      )).resolves.toMatchObject({
        revision: 8,
        summary: 'Edited after the latest validation run.',
      });
    });
  });

  it('projects rejected feedback into its editable revision without internal lineage', async () => {
    const details = reviewDecisionDetailsCodec.encode({
      outcome: 'rejected',
      reason: 'Clarify the package summary.',
      feedback: [{
        source: 'review',
        feedbackId: ids.feedback,
        code: 'summary_unclear',
        message: 'Explain what this package changes.',
        locator: {
          area: 'package',
          target: { kind: 'package' },
          pointer: '/summary',
        },
        relatedLocators: [],
      }],
    });
    const detailsHash = canonicalJsonSha256(details);
    const lineageHash = 'f'.repeat(64);
    await withReplicaFixtureWrites(database, async () => {
      await insertRejectedSubmissionEvidence({
        detailsEnvelope: details,
        detailsHash,
        contentHash: lineageHash,
      });
      await database.query(`
        update workshop_package_version_workflows
        set revised_from_submission_id = $1
        where work_item_id = $2
      `, [ids.submission, ids.activeWorkItem]);
    });

    const shell = await inTransaction(
      (transaction) => readModel.readEditorShell(transaction, owner, ids.activeDraft),
    );
    expect(shell).toMatchObject({
      stage: 'draft',
      rejection: {
        feedback: [{
          source: 'review',
          code: 'summary_unclear',
          feedbackId: ids.feedback,
        }],
      },
      permissions: { canEdit: true },
    });
    expect(JSON.stringify(shell)).not.toContain('revisedFromSubmissionId');
    expect(JSON.stringify(shell?.rejection)).not.toContain('decisionId');
    expect(JSON.stringify(shell?.rejection)).not.toContain('submissionId');
    expect(JSON.stringify(shell?.rejection)).not.toContain('detailsHash');
  });

  it.each(['schema', 'hash'] as const)(
    'preserves the specific rejected decision %s failure in the editor',
    async (invalid) => {
      const details = invalid === 'schema'
        ? { schemaVersion: 1, data: { outcome: 'rejected', reason: 'Needs changes', feedback: [{}] } }
        : reviewDecisionDetailsCodec.encode({ outcome: 'rejected', reason: 'Needs changes', feedback: [] });
      await withReplicaFixtureWrites(database, async () => {
        await insertRejectedSubmissionEvidence({
          detailsEnvelope: details,
          detailsHash: invalid === 'hash' ? 'a'.repeat(64) : canonicalJsonSha256(details),
          contentHash: 'f'.repeat(64),
        });
        await database.query(`
          update workshop_package_version_workflows
          set revised_from_submission_id = $1 where work_item_id = $2
        `, [ids.submission, ids.activeWorkItem]);
      });

      await expect(inTransaction((transaction) => readModel.readEditorShell(
        transaction, owner, ids.activeDraft,
      ))).rejects.toMatchObject({
        code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED',
        ...(invalid === 'schema'
          ? { cause: { name: 'ZodError', issues: expect.any(Array) } }
          : { message: 'Workshop review decision hash does not match' }),
      });
    },
  );

  it('fails closed on an invalid Draft payload even when its hash and size match', async () => {
    const invalidEnvelope = { ...encodeAuthoringDraftForStorage(createValidationFixtureDraft()).envelope, data: {} };
    await replaceActiveDraftEnvelope(invalidEnvelope);

    const failure = await inTransaction(
      (transaction) => readModel.readEditorShell(transaction, owner, ids.activeDraft),
    ).catch((error: unknown) => error);
    expect(readWorkshopFailurePhase(failure)).toEqual({
      phase: 'draft_projection', durationMs: expect.any(Number), classification: 'schema_validation',
    });
  });

  it('bounds the final serialized section response after JSON escaping', async () => {
    await replaceActiveDraftEnvelope(encodeAuthoringDraftForStorage({
      ...createValidationFixtureDraft(),
      entries: {},
      ordering: emptyOrdering,
      readme: '\u0001'.repeat(2 * 1024 * 1024),
    }).envelope);

    await expect(inTransaction(
      (transaction) => readModel.readEditorShell(transaction, owner, ids.activeDraft),
    )).resolves.toMatchObject({ contentSummary: { hasReadme: true } });
    const readme = await inTransaction(
      (transaction) => readModel.readReadme(transaction, owner, ids.activeDraft),
    );
    expect(() => encodeAuthoringReadResponse('README', { schemaVersion: 1, data: readme }))
      .toThrow(expect.objectContaining({ code: 'AUTHORING_SECTION_TOO_LARGE' }));
  });

  it('does not create a publisher profile while reading an unknown verified identity', async () => {
    const before = await database.query<{ count: number }>(
      'select count(*)::int as count from workshop_publisher_profiles',
    );
    const identity = createWorkshopIdentityService(
      createDrizzleProfilePersistence(testDatabase.execute),
      () => '019b1022-8a8e-7a86-96e8-3d458ac39015',
    );
    const requestIdentity = createWorkshopRequestIdentity(identity);
    const environmentValues = environment();
    const { token } = await createDiscordSessionToken({
      id: '999999999999999999',
      username: 'newcomer',
      displayName: 'Newcomer',
      avatarHash: null,
    }, readAuthSessionRuntimeConfig(environmentValues), DAOYUAN_WIKI_LEGAL_VERSION);
    const request = new Request('https://daoyuan.example/workshop', {
      headers: { Cookie: `daoyuan-session-development=${token}` },
    });

    await expect(requestIdentity.withReadOnlyActor(
      request,
      (actor, transaction) => readAuthoringDashboardPage(transaction, actor, DEFAULT_AUTHORING_DASHBOARD_QUERY),
      environmentValues,
    )).resolves.toBeNull();
    const after = await database.query<{ count: number }>(
      'select count(*)::int as count from workshop_publisher_profiles',
    );
    expect(after.rows[0]?.count).toBe(before.rows[0]?.count);
  });
});
