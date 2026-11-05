import { legacyAuthoringDraftCodecV3 } from '@daoyuan/domain/mod-content/draft';
import { storedSubmissionContentDataSchema } from '@daoyuan/domain/submission/content';
import { isWorkshopEntityEntry } from '@daoyuan/domain/entry-content/facts';
import { createDymodTestWorldbook, dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';

import { createHash } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  authoringDraftDataSchema,
  type AuthoringDraftData,
} from '@daoyuan/domain/mod-content';
import { WORKSHOP_COVER_ASSET_PATH } from '@daoyuan/domain/assets';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import {
  WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES,
  createDrizzleProfilePersistence,
  createWorkshopIdentityService,
  createWorkshopRequestIdentity,
  type WorkshopDatabaseTransaction,
} from '@daoyuan/workshop-governance/identity/server';
import {
  projectAuthoringDraftToSubmissionContent,
} from '@daoyuan/domain/submission/content';
import {
  storedValidationSnapshotDataSchema,
} from '@daoyuan/domain/submission/validation-snapshot';
import {
  encodeSubmissionContent,
  encodeValidatedSnapshotSubmissionCandidate,
  encodeValidationExecutionReport,
  encodeValidationSnapshot,
  sha256CanonicalJson,
} from '@daoyuan/validation/server';
import { createStaticWorkshopValidationCatalogPort } from '@daoyuan/validation/testing/static-catalog';
import {
  expectValidationSnapshotEnvelopesAreProjected,
  inLoggedTransaction,
  type QueryLogEntry,
} from '@daoyuan/database/testing/workshop/query-log';
import { reviewDecisionDetailsCodec } from '@daoyuan/review/domain';
import {
  trustedCatalogSnapshotCodec,
  trustedCatalogSnapshotDataSchemaV2,
} from '@daoyuan/domain/resolution';
import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { createDiscordSessionToken } from '@daoyuan/auth/session/server';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { readWorkshopFailurePhase } from '@daoyuan/workshop-observability/server/failure-phase';
import {
  withReplicaFixtureWrites,
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';

import { encodeAuthoringDraftForStorage } from '@daoyuan/editor/drafts';
import { encodeAuthoringDraftSliceForStorage } from '@daoyuan/editor/drafts/draft-slice-storage';
import type {
  AuthoringDraftSliceAddressV2,
} from '@daoyuan/domain/mod-content/draft-slices';
import { readAuthoringDashboardPage } from './dashboard-query';
import { DEFAULT_AUTHORING_DASHBOARD_QUERY } from '@daoyuan/editor/authoring/domain/dashboard-page';
import {
  readAuthoringEditorPageBundle,
  readAuthoringEditorShell,
  readAuthoringValidationFindings,
  type AuthoringEditorQueryOptions,
} from './editor-query';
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
import type {
  WorkshopAuthoringEditorPageRequest,
  WorkshopAuthoringEditorPageSection,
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
  validationClaim: '019b1022-8a8e-7a86-96e8-3d458ac39014',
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

async function insertDraft(
  draftId: string,
  workItemId: string,
  displayName: string,
  frozen: boolean,
): Promise<void> {
  const encoded = encodeAuthoringDraftForStorage({
    ...createValidationFixtureDraft(),
    displayName,
    entries: {},
    ordering: { openingPresetOrder: [], worldbookOrder: [], regexOrder: [], styleOrder: [], scriptOrder: [] },
  });
  await database.query(`
    insert into workshop_authoring_drafts (
      draft_id, work_item_id, content_envelope, content_hash, payload_bytes,
      base_content_hash, base_payload_bytes,
      created_by_profile_id, updated_by_profile_id, frozen_at
    ) values ($1, $2, $3::jsonb, $4, $5, $4, $5, $6, $6, $7)
  `, [
    draftId,
    workItemId,
    JSON.stringify(encoded.envelope),
    encoded.contentHash,
    encoded.payloadBytes,
    ids.owner,
    frozen ? '2026-07-19T01:00:00.000Z' : null,
  ]);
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

async function replaceActiveDraftAssets(
  assets: AuthoringDraftData['assets'],
): Promise<void> {
  const encoded = encodeAuthoringDraftForStorage(authoringDraftDataSchema.parse({
    ...createValidationFixtureDraft(),
    displayName: 'Active',
    assets,
  }));
  await withReplicaFixtureWrites(database, async () => {
    await database.query(`
      update workshop_authoring_drafts set
        content_envelope = $1::jsonb, content_hash = $2, payload_bytes = $3,
        base_content_hash = $2, base_payload_bytes = $3
      where draft_id = $4
    `, [
      JSON.stringify(encoded.envelope),
      encoded.contentHash,
      encoded.payloadBytes,
      ids.activeDraft,
    ]);
  });
}

async function replaceActiveDraftEnvelope(envelope: unknown, revision = 0): Promise<void> {
  const canonical = requireCanonicalJson(envelope);
  const hash = createHash('sha256').update(canonical, 'utf8').digest('hex');
  await withReplicaFixtureWrites(database, () => database.query(`
    update workshop_authoring_drafts set
      content_envelope = $1::jsonb, content_hash = $2, payload_bytes = $3,
      base_content_hash = $2, base_payload_bytes = $3, revision = $4
    where draft_id = $5
  `, [JSON.stringify(envelope), hash, Buffer.byteLength(canonical), revision, ids.activeDraft]));
}

async function insertActiveDraftSliceEnvelope(
  address: AuthoringDraftSliceAddressV2,
  envelope: unknown,
  revision = 1,
): Promise<void> {
  const canonical = requireCanonicalJson(envelope);
  const hash = createHash('sha256').update(canonical, 'utf8').digest('hex');
  await withReplicaFixtureWrites(database, () => database.query(`
    insert into workshop_authoring_draft_slices
      (draft_id, kind, item_key, draft_revision, value_envelope, value_hash, value_bytes)
    values ($1, $2, $3, $4, $5::jsonb, $6, $7)
  `, [ids.activeDraft, address.kind, address.itemKey, revision, JSON.stringify(envelope), hash, Buffer.byteLength(canonical)]));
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
        WORKSHOP_COVER_ASSET_PATH,
        coverPrivateObjectId,
        coverSha256,
      ),
    },
  }));
  const projected = projectAuthoringDraftToSubmissionContent({
    packageId: `mod:${ownerPublisherId}.snow`,
    packageType: 'mod',
    baseReleaseId: null,
    // Worldbook-only content reads the same through the shipped materialized reader.
    draft: legacyAuthoringDraftCodecV3.encode(submittedDraft.envelope.data as never),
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
    await database.query(
      'delete from workshop_authoring_drafts where draft_id = $1',
      [ids.activeDraft],
    );
    await database.query(
      'delete from workshop_package_version_workflows where work_item_id = $1',
      [ids.activeWorkItem],
    );
    await insertRejectedSubmissionEvidence({
      detailsEnvelope: rejection,
      detailsHash: sha256CanonicalJson(rejection).sha256,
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

async function insertRejectedSubmissionEvidence(input: Readonly<{
  detailsEnvelope: unknown;
  detailsHash: string;
  contentEnvelope?: unknown;
  contentHash: string;
  payloadBytes?: number;
}>): Promise<void> {
  const frozenSnapshot = {
    schemaVersion: 1,
    data: {
      catalogHash: input.contentHash,
      trustedCatalog: { schemaVersion: 1, data: {} },
      assetSources: {},
    },
  };
  const validationResult = { schemaVersion: 1, data: {} };
  await database.query(`
    insert into workshop_validation_snapshots (
      snapshot_id, package_record_id, work_item_id, draft_id, revision,
      source_draft_hash, snapshot_hash, content_envelope, payload_bytes,
      created_by_profile_id, created_at
    ) values (
      $1, $2, $3, $4, 0, $5, $5, $6::jsonb, 1, $7,
      '2026-07-19T02:00:00Z'
    )
  `, [
    ids.snapshot,
    ids.package,
    ids.terminalWorkItem,
    ids.terminalDraft,
    input.contentHash,
    JSON.stringify(frozenSnapshot),
    ids.owner,
  ]);
  await database.query(`
    insert into workshop_validation_runs (
      validation_run_id, snapshot_id, ruleset_version, status,
      claim_token, claim_generation, attempt_count,
      claim_acquired_at, report_envelope, report_hash,
      error_count, warning_count, info_count,
      submission_candidate_envelope, submission_content_hash,
      submission_payload_bytes, created_by_profile_id, created_at, deadline_at,
      started_at, completed_at, updated_at
    ) values (
      $1, $2, 'authoring-read-v1', 'completed', $3, 1, 1,
      '2026-07-19T02:00:00Z', $4::jsonb, $5, 0, 0, 0,
      $6::jsonb, $5, $7, $8, '2026-07-19T02:00:00Z',
      '2026-07-19T02:01:00Z', '2026-07-19T02:00:00Z',
      '2026-07-19T02:00:01Z', '2026-07-19T02:00:01Z'
    )
  `, [
    ids.validationRun,
    ids.snapshot,
    ids.validationClaim,
    JSON.stringify(validationResult),
    input.contentHash,
    JSON.stringify(input.contentEnvelope ?? validationResult),
    input.payloadBytes ?? 1,
    ids.owner,
  ]);
  await database.query(`
    insert into workshop_submissions (
      submission_id, package_record_id, package_id, work_item_id,
      validation_run_id, content_hash, review_queue_summary_envelope,
      version, submitted_by_profile_id, submitted_at
    ) values (
      $1, $2, $3, $4, $5, $6, $7::jsonb, '1.0.0', $8,
      '2026-07-19T02:00:00Z'
    )
  `, [
    ids.submission,
    ids.package,
    `mod:${ownerPublisherId}.snow`,
    ids.terminalWorkItem,
    ids.validationRun,
    input.contentHash,
    JSON.stringify(reviewQueueSummaryEnvelope),
    ids.owner,
  ]);
  await database.query(`
    insert into workshop_review_decisions (
      decision_id, submission_id, package_record_id, outcome,
      reviewer_profile_id, reviewer_effective_role, details_envelope,
      details_hash, audit_event_id, decided_at
    ) values (
      $1, $2, $3, 'rejected', $4, 'admin', $5::jsonb, $6, $7,
      '2026-07-19T02:30:00Z'
    )
  `, [
    ids.decision,
    ids.submission,
    ids.package,
    ids.admin,
    JSON.stringify(input.detailsEnvelope),
    input.detailsHash,
    ids.auditEvent,
  ]);
}

async function seedDashboard(): Promise<void> {
  await withReplicaFixtureWrites(database, async () => {
    await database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name, public_display_name
      ) values
        ($1, $2, $3, 'owner', 'Owner', 'Owner'),
        ($4, $5, $6, 'admin', 'Admin', 'Admin')
    `, [
      ids.owner,
      `dsk_v1_${'1'.repeat(64)}`,
      ownerPublisherId,
      ids.admin,
      `dsk_v1_${'2'.repeat(64)}`,
      adminPublisherId,
    ]);
    await database.query(`
      insert into workshop_profile_usage (
        profile_id, unpublished_content_bytes, unpublished_private_blob_bytes,
        private_blob_reserved_bytes
      ) values ($1, 4096, 8192, 1024), ($2, 0, 0, 0)
    `, [ids.owner, ids.admin]);
    await database.query(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id,
        created_by_profile_id
      ) values ($1, 'mod', 'snow', $2, $3, $2)
    `, [ids.package, ids.owner, ownerPublisherId]);
    await database.query(`
      insert into workshop_package_version_workflows (
        work_item_id, package_record_id, status, created_by_profile_id,
        created_at, updated_at, completed_at
      ) values
        ($1, $2, 'rejected', $3, '2026-07-19T02:00:00Z',
          '2026-07-19T02:00:00Z', '2026-07-19T02:00:00Z'),
        ($4, $2, 'draft', $3, '2026-07-19T01:00:00Z',
          '2026-07-19T01:00:00Z', null)
    `, [
      ids.terminalWorkItem,
      ids.package,
      ids.owner,
      ids.activeWorkItem,
    ]);
    await insertDraft(ids.terminalDraft, ids.terminalWorkItem, 'Terminal', true);
    await insertDraft(ids.activeDraft, ids.activeWorkItem, 'Active', false);

    await database.query(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id,
        created_by_profile_id
      ) values ($1, 'dlc', 'official', null, null, $2)
    `, [ids.dlcPackage, ids.admin]);
    await database.query(`
      insert into workshop_package_version_workflows (
        work_item_id, package_record_id, status, created_by_profile_id
      ) values ($1, $2, 'draft', $3)
    `, [ids.dlcWorkItem, ids.dlcPackage, ids.admin]);
    await insertDraft(ids.dlcDraft, ids.dlcWorkItem, 'Official', false);

    await database.query(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id,
        created_by_profile_id, first_published_at, deleted_at,
        deleted_by_profile_id, availability_revision,
        availability_updated_at, created_at, updated_at
      ) values (
        $1, 'mod', 'removed', $2, $3, $2,
        '2026-07-19T00:00:00Z', '2026-07-19T03:00:00Z', $2,
        1, '2026-07-19T03:00:00Z', '2026-07-19T00:00:00Z',
        '2026-07-19T03:00:00Z'
      )
    `, [ids.removedPackage, ids.owner, ownerPublisherId]);
    await database.query(`
      insert into workshop_package_version_workflows (
        work_item_id, package_record_id, status, created_by_profile_id, completed_at
      ) values ($1, $2, 'published', $3, '2026-07-19T01:00:00Z')
    `, [ids.removedWorkItem, ids.removedPackage, ids.owner]);
    await insertDraft(ids.removedDraft, ids.removedWorkItem, 'Removed', true);
    await database.query(`
      insert into workshop_package_releases (
        release_id, release_publication_id, build_id, package_record_id,
        content_hash, version, display_name, summary, tags, environment,
        manifest_envelope, manifest_hash, manifest_byte_length,
        signature_algorithm, signing_key_id, trust_domain, artifact_object_id,
        published_at
      ) values (
        $1, $2, $3, $4, $5, '1.0.0', 'Removed',
        'A small Workshop test package.', array[]::text[], 'preview',
        '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb,
        $5, 1, 'Ed25519', 'test-key', 'preview', $6,
        '2026-07-19T00:00:00Z'
      )
    `, [
      ids.removedRelease,
      ids.removedPublication,
      ids.removedBuild,
      ids.removedPackage,
      'a'.repeat(64),
      ids.removedArtifact,
    ]);
    await database.query(`
      insert into workshop_submissions (
        submission_id, package_record_id, package_id, work_item_id,
        validation_run_id, content_hash, review_queue_summary_envelope,
        version, submitted_by_profile_id, submitted_at
      ) values ($1, $2, $3, $4, $5, $6, $7::jsonb, '1.0.0', $8, $9)
    `, [
      ids.removedSubmission,
      ids.removedPackage,
      `mod:${ownerPublisherId}.removed`,
      ids.removedWorkItem,
      ids.removedValidation,
      'a'.repeat(64),
      JSON.stringify({
        schemaVersion: 1,
        data: {
          packageId: `mod:${ownerPublisherId}.removed`,
          packageType: 'mod',
          version: '1.0.0',
          displayName: 'Removed',
        },
      }),
      ids.owner,
      '2026-07-19T00:00:00Z',
    ]);
    await database.query(`
      insert into workshop_package_release_authoring_snapshots (
        release_id, source_submission_id, source_content_hash,
        snapshot_envelope, snapshot_hash
      ) values ($1, $2, $3, $4::jsonb, $3)
    `, [
      ids.removedRelease,
      ids.removedSubmission,
      'a'.repeat(64),
      JSON.stringify({
        schemaVersion: 1,
        data: {
          releaseId: ids.removedRelease,
          sourceSubmissionId: ids.removedSubmission,
          sourceContentHash: 'a'.repeat(64),
        },
      }),
    ]);
  });
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  database = testDatabase.database;
  await seedDashboard();
});

afterEach(async () => {
  await testDatabase.close();
});

describe('Workshop authoring private read models', () => {
  it('pages the admin ownership scope before loading Draft content and keeps equal-name ordering stable', async () => {
    const foreignPackage = '019b1022-8a8e-7a86-96e8-3d458ac39061';
    const foreignWorkflow = '019b1022-8a8e-7a86-96e8-3d458ac39062';
    const foreignDraft = '019b1022-8a8e-7a86-96e8-3d458ac39063';
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        insert into workshop_packages (package_record_id, type, slug, created_by_profile_id)
        values ($1, 'dlc', 'another', $2)
      `, [foreignPackage, ids.owner]);
      await database.query(`
        insert into workshop_package_version_workflows (work_item_id, package_record_id, status, created_by_profile_id)
        values ($1, $2, 'draft', $3)
      `, [foreignWorkflow, foreignPackage, ids.owner]);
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
    if (!isWorkshopEntityEntry(entry)) throw new Error('Expected a worldbook fixture');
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
    expect(result.entries?.entries).toEqual([{ entryId, type: 'worldbook', localId: 0, label: 'Snow', order: 0 }]);
    expect(result.styles?.styles).toEqual([{ path: 'assets/large.css', order: 0, byteLength: 3 * 512 * 1024 }]);
    expect(result.basicPage).toMatchObject({ editable: true, basic: result.basic });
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
    expect(pages.entries?.entryList.entries).toEqual([]);
    expect(pages.entries?.selectedEntry).toBeNull();
    expect(pages.styles?.styleList.styles).toEqual([]);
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
    expect(result.defaultEntry?.selectedEntry?.entryId).toBe(entryId);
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
        WORKSHOP_COVER_ASSET_PATH,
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
          label: 'Submitted cover', path: WORKSHOP_COVER_ASSET_PATH, blobId: `sha256:${'9'.repeat(64)}`,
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
      await database.query(`
        insert into workshop_validation_snapshots (
          snapshot_id, package_record_id, work_item_id, draft_id, revision,
          source_draft_hash, snapshot_hash, content_envelope, payload_bytes,
          created_by_profile_id
        ) values (
          $1, $2, $3, $4, 0, $5, $5,
          $6::jsonb, 1, $7
        )
      `, [
        ids.snapshot,
        ids.package,
        ids.activeWorkItem,
        ids.activeDraft,
        'a'.repeat(64),
        JSON.stringify({
          schemaVersion: 1,
          data: {
            catalogHash: 'a'.repeat(64),
            trustedCatalog: { schemaVersion: 1, data: {} },
            assetSources: {},
          },
        }),
        ids.owner,
      ]);
      await database.query(`
        insert into workshop_validation_runs (
          validation_run_id, snapshot_id, ruleset_version, created_by_profile_id
        ) values ($1, $2, 'authoring-read-v1', $3)
      `, [
        ids.newerValidation,
        ids.snapshot,
        ids.owner,
      ]);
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
    const detailsHash = sha256CanonicalJson(details).sha256;
    const lineageHash = 'f'.repeat(64);
    await withReplicaFixtureWrites(database, async () => {
      // Make the rejected terminal workflow the package current workflow.
      await database.query(
        'delete from workshop_authoring_drafts where draft_id = $1',
        [ids.activeDraft],
      );
      await database.query(
        'delete from workshop_package_version_workflows where work_item_id = $1',
        [ids.activeWorkItem],
      );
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

  it('returns bounded editor sections, safe private assets and small validation metadata', async () => {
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
      entries: {
        [entryId]: createValidationFixtureDraft().entries[entryId],
      },
      ordering: {
        openingPresetOrder: [],
        worldbookOrder: [entryId],
        regexOrder: [],
        styleOrder: ['assets/theme.css'],
        scriptOrder: [],
      },
      readme: '# Snow\n',
      styles: { 'assets/theme.css': '.snow { color: white; }\n' },
      assets: {
        [assetId]: {
          label: 'Snow portrait',
          path: 'assets/snow.webp',
          blobId: assetBlobId,
          source: {
            kind: 'draft_private',
            privateObjectId: ids.privateObject,
            blobId: assetBlobId,
          },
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
      catalogHash: sha256CanonicalJson(trustedCatalog).sha256,
      trustedCatalog,
    });
    const encodedSnapshot = encodeValidationSnapshot(snapshot);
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
    const encodedReport = encodeValidationExecutionReport({
      ...reportLineage,
      status: 'completed',
      findings: [finding],
      summary: { errorCount: 1, warningCount: 0, infoCount: 0, gate: 'blocked' },
    });
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_authoring_drafts set
          revision = 7, content_envelope = $1::jsonb, content_hash = $2,
          payload_bytes = $3, base_content_hash = $2, base_payload_bytes = $3,
          updated_at = '2026-07-19T04:00:00Z'
        where draft_id = $4
      `, [JSON.stringify(encoded.envelope), encoded.contentHash, encoded.payloadBytes, ids.activeDraft]);
      await database.query(`
        insert into workshop_package_asset_identities (asset_id, package_record_id)
        values ($1, $2)
      `, [ids.asset, ids.package]);
      await database.query(`
        insert into workshop_private_image_objects (
          private_object_id, source_upload_intent_id, owner_profile_id,
          package_record_id, environment, state, pathname, blob_url, blob_id,
          sha256, mime_type, normalizer_version, width, height, byte_length,
          blur_data_url, etag, reference_count, mutable_reference_count
        ) values (
          $1, $2, $3, $4, 'preview', 'active', $5, $6, $7, $8,
          'image/webp', 'static-lossless-webp-v3', 64, 96, 4096,
          'data:image/webp;base64,AAAA', 'private-etag', 1, 1
        )
      `, [
        ids.privateObject,
        ids.sourceIntent,
        ids.owner,
        ids.package,
        `packages/${ids.package}/drafts/${ids.activeDraft}/assets/${ids.privateObject}/${assetSha256}.webp`,
        'https://private.example/snow.webp',
        assetBlobId,
        assetSha256,
      ]);
      await database.query(`
        insert into workshop_draft_private_image_references (
          draft_id, asset_id, private_object_id, package_record_id
        ) values ($1, $2, $3, $4)
      `, [ids.activeDraft, ids.asset, ids.privateObject, ids.package]);

      await database.query(`
        insert into workshop_validation_snapshots (
          snapshot_id, package_record_id, work_item_id, draft_id, revision,
          source_draft_hash, snapshot_hash, content_envelope, payload_bytes,
          created_by_profile_id
        ) values ($1, $2, $3, $4, 7, $5, $6, $7::jsonb, $8, $9)
      `, [
        ids.snapshot,
        ids.package,
        ids.activeWorkItem,
        ids.activeDraft,
        encoded.contentHash,
        encodedSnapshot.snapshotHash,
        JSON.stringify(encodedSnapshot.envelope),
        Buffer.byteLength(encodedSnapshot.canonicalJson, 'utf8'),
        ids.owner,
      ]);
      await database.query(`
        insert into workshop_validation_runs (
          validation_run_id, snapshot_id, ruleset_version, status,
          dispatch_updated_at,
          claim_token, claim_generation, attempt_count,
          claim_acquired_at, report_envelope, report_hash,
          error_count, warning_count, info_count, created_by_profile_id,
          created_at, deadline_at, started_at, completed_at, updated_at
        ) values (
          $1, $2, 'authoring-read-v1', 'completed',
          '2026-07-19T02:00:00Z', $3, 1, 1,
          statement_timestamp(), $4::jsonb, $5,
          1, 0, 0, $6, '2026-07-19T02:00:00Z',
          '2026-07-19T02:01:00Z', '2026-07-19T02:00:00Z',
          '2026-07-19T02:00:01Z', '2026-07-19T02:00:01Z'
        )
      `, [
        ids.validationRun,
        ids.snapshot,
        ids.validationClaim,
        JSON.stringify(encodedReport.envelope),
        encodedReport.reportHash,
        ids.owner,
      ]);
    });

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
    const sections = await inTransaction(async (transaction) => ({
      basic: await readModel.readEditorBasic(transaction, owner, ids.activeDraft),
      relations: await readModel.readEditorRelations(transaction, owner, ids.activeDraft),
      entryList: await readModel.readEntryList(transaction, owner, ids.activeDraft),
      entry: await readModel.readEntry(transaction, owner, { draftId: ids.activeDraft, entryId }),
      readme: await readModel.readReadme(transaction, owner, ids.activeDraft),
      styleList: await readModel.readStyleList(transaction, owner, ids.activeDraft),
      style: await readModel.readStyle(transaction, owner, {
        draftId: ids.activeDraft, path: 'assets/theme.css',
      }),
    }));
    expect(sections).toMatchObject({
      basic: { displayName: 'Snow', revision: 7 },
      relations: { dependencies: { 'daoyuan.core': '^5.2.0' } },
      entryList: { entries: [{ entryId, type: 'worldbook' }] },
      entry: { entryId, entry: { type: 'worldbook' } },
      readme: { readme: '# Snow\n' },
      styleList: { styles: [{ path: 'assets/theme.css', order: 0 }] },
      style: { content: '.snow { color: white; }\n' },
    });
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
    const serializedAssets = JSON.stringify(assets);
    expect(serializedAssets).not.toMatch(/privateObjectId|blobId|sha256|pathname|blob_url/iu);
    const assetSelectQueries = assetQueries.filter(({ query }) => /^select\b/iu.test(query.trim()));
    expect(assetSelectQueries.length).toBeLessThanOrEqual(3);
    expect(assetSelectQueries.filter(({ query }) => (
      query.includes('workshop_authoring_draft_slices')
    )).length).toBeLessThanOrEqual(1);

    const bundleQueries: QueryLogEntry[] = [];
    const bundle = await inLoggedTransaction(database, bundleQueries, (transaction) => (
      readModel.readEditorPageBundle(transaction, owner, ids.activeDraft, { section: 'basic' })
    ));
    if (!bundle) throw new Error('Expected an editor page bundle');
    expect(bundle).toMatchObject({ packageId: `mod:${ownerPublisherId}.snow`, editable: true });
    expect(bundle.basic).toEqual(sections.basic);
    expect(bundle.assets).toEqual(assets);
    expect(bundleQueries.filter(({ query }) => (
      query.includes('"workshop_authoring_drafts"."content_envelope"')
    )).length).toBeLessThanOrEqual(1);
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
    expect(leafPages.entries?.assets).toEqual(assets);
    expect(leafPages.relations).not.toHaveProperty('assets');

    await expect(inTransaction(
      (transaction) => readModel.readValidationFindings(
        transaction,
        owner,
        { draftId: ids.activeDraft, offset: 0 },
      ),
    )).resolves.toMatchObject({ total: 1, findings: [finding], nextOffset: null });

    const originalDraft = await database.query<{ content_envelope: Record<string, unknown> }>(`
      select content_envelope from workshop_authoring_drafts where draft_id = $1
    `, [ids.activeDraft]);
    const envelope = originalDraft.rows[0]!.content_envelope;
    const unreadableSummary = {
      ...envelope,
      data: { ...(envelope.data as Record<string, unknown>), readme: { invalid: true } },
    };
    await withReplicaFixtureWrites(database, () => database.query(`
      update workshop_authoring_drafts set content_envelope = $1::jsonb where draft_id = $2
    `, [JSON.stringify(unreadableSummary), ids.activeDraft]));
    try {
      await expect(inTransaction((transaction) => readModel.readValidationFindings(
        transaction, owner, { draftId: ids.activeDraft, offset: 0 },
      ))).resolves.toMatchObject({ total: 1, findings: [finding] });
      await expect(inTransaction((transaction) => readModel.readEditorShell(transaction, owner, ids.activeDraft)))
        .rejects.toBeDefined();
    } finally {
      await withReplicaFixtureWrites(database, () => database.query(`
        update workshop_authoring_drafts set content_envelope = $1::jsonb where draft_id = $2
      `, [JSON.stringify(envelope), ids.activeDraft]));
    }

    const largeReportData = {
      ...reportLineage,
      status: 'completed' as const,
      findings: Array.from({ length: 1024 }, () => ({ ...finding, message: 'x'.repeat(1000) })),
      summary: { errorCount: 1024, warningCount: 0, infoCount: 0, gate: 'blocked' as const },
    };
    const largeReport = encodeValidationExecutionReport(largeReportData);
    expect(Buffer.byteLength(largeReport.canonicalJson)).toBeGreaterThan(1024 * 1024);
    await withReplicaFixtureWrites(database, () => database.query(`
      update workshop_validation_runs set report_envelope = $1::jsonb, report_hash = $2,
        error_count = 1024 where validation_run_id = $3
    `, [JSON.stringify(largeReport.envelope), largeReport.reportHash, ids.validationRun]));
    const statusQueries: QueryLogEntry[] = [];
    const largeShell = await inLoggedTransaction(database, statusQueries, (transaction) => (
      readModel.readEditorShell(transaction, owner, ids.activeDraft)
    ));
    expect(largeShell?.validation).toMatchObject({ status: 'completed', summary: largeReportData.summary });
    let statusWireBytes = 0;
    for (const query of statusQueries.filter(({ query }) => /^select\b/iu.test(query.trim()))) {
      const result = await database.query(query.query, [...query.params]);
      statusWireBytes += Buffer.byteLength(JSON.stringify(result.rows));
    }
    expect(statusWireBytes).toBeGreaterThan(0);
    expect(statusWireBytes).toBeLessThan(4096);

    const replaceReport = (data: unknown) => withReplicaFixtureWrites(database, () => database.query(`
      update workshop_validation_runs set report_envelope = $1::jsonb where validation_run_id = $2
    `, [JSON.stringify({ schemaVersion: 1, data }), ids.validationRun]));
    await replaceReport({ ...largeReportData, findings: [{ unrelatedInvalidFinding: true }] });
    await expect(inTransaction((transaction) => readModel.readEditorShell(transaction, owner, ids.activeDraft)))
      .resolves.toEqual(largeShell);
    await expect(inTransaction((transaction) => readModel.readValidationFindings(transaction, owner, { draftId: ids.activeDraft, offset: 0 })))
      .rejects.toMatchObject({ code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED' });
    for (const invalidMetadata of [
      { ...largeReportData, summary: { ...largeReportData.summary, gate: 'passed' } },
      { ...largeReportData, summary: { ...largeReportData.summary, errorCount: 1023 } },
      { ...largeReportData, draftId: ids.removedDraft },
    ]) {
      await replaceReport(invalidMetadata);
      await expect(inTransaction((transaction) => readModel.readEditorShell(transaction, owner, ids.activeDraft)))
        .rejects.toMatchObject({ code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED' });
    }

    const passedReportData = {
      ...reportLineage,
      status: 'completed' as const,
      findings: [],
      summary: {
        errorCount: 0,
        warningCount: 0,
        infoCount: 0,
        gate: 'passed' as const,
      },
    };
    const passedButOldRuleset = encodeValidationExecutionReport(passedReportData);
    const submissionCandidate = encodeValidatedSnapshotSubmissionCandidate({
      validationRunId: ids.validationRun,
      snapshotId: ids.snapshot,
      snapshotHash: encodedSnapshot.snapshotHash,
      rulesetVersion: passedReportData.rulesetVersion,
      snapshot,
      report: passedReportData,
    });
    if (!submissionCandidate.success) {
      throw new Error(`Expected a valid submission candidate: ${submissionCandidate.reason}`);
    }
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_validation_runs set
          report_envelope = $1::jsonb, report_hash = $2,
          error_count = 0, warning_count = 0, info_count = 0,
          submission_candidate_envelope = $4::jsonb,
          submission_content_hash = $5, submission_payload_bytes = $6
        where validation_run_id = $3
      `, [
        JSON.stringify(passedButOldRuleset.envelope),
        passedButOldRuleset.reportHash,
        ids.validationRun,
        JSON.stringify(submissionCandidate.envelope),
        submissionCandidate.contentHash,
        submissionCandidate.payloadBytes,
      ]);
    });
    await expect(inTransaction(
      (transaction) => readModel.readEditorShell(transaction, owner, ids.activeDraft),
    )).resolves.toMatchObject({
      validation: {
        status: 'completed',
        matchesDraftRevision: true,
        staleReasons: ['ruleset_changed'],
        isStale: true,
        canSubmit: false,
      },
    });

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
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        insert into workshop_validation_runs (
          validation_run_id, snapshot_id, ruleset_version, status,
          dispatch_updated_at,
          claim_token, claim_generation, attempt_count,
          claim_acquired_at, report_envelope, report_hash,
          created_by_profile_id, created_at, started_at, completed_at, updated_at
        ) values (
          $1, $2, 'authoring-read-v2', 'failed',
          statement_timestamp() + interval '1 second', $3, 1, 1,
          statement_timestamp() + interval '1 second', $4::jsonb, $5,
          $6, statement_timestamp() + interval '1 second',
          statement_timestamp() + interval '1 second',
          statement_timestamp() + interval '1 second',
          statement_timestamp() + interval '1 second'
        )
      `, [
        ids.newerValidation,
        ids.snapshot,
        ids.removedValidation,
        JSON.stringify(newerUnboundReport.envelope),
        newerUnboundReport.reportHash,
        ids.owner,
      ]);
      await database.query(`
        insert into workshop_submissions (
          submission_id, package_record_id, package_id, work_item_id,
          validation_run_id, content_hash,
          review_queue_summary_envelope, version, submitted_by_profile_id,
          submitted_at
        ) values (
          $1, $2, $3, $4, $5, $6,
          $7::jsonb, '1.0.0', $8, statement_timestamp()
        )
      `, [
        ids.submission,
        ids.package,
        `mod:${ownerPublisherId}.snow`,
        ids.activeWorkItem,
        ids.validationRun,
        submissionCandidate.contentHash,
        JSON.stringify(reviewQueueSummaryEnvelope),
        ids.owner,
      ]);
      await database.query(`
        update workshop_package_version_workflows
        set status = 'awaiting_review' where work_item_id = $1
      `, [ids.activeWorkItem]);
      await database.query(`
        update workshop_authoring_drafts
        set frozen_at = statement_timestamp() where draft_id = $1
      `, [ids.activeDraft]);
    });

    const historicalReadModel = createReadModel({
      validationCatalog: {
        readCurrent: async () => {
          throw new Error('Historical evidence must not read the current catalog');
        },
      },
    });
    await expect(inTransaction(
      (transaction) => historicalReadModel.readEditorShell(
        transaction,
        owner,
        ids.activeDraft,
      ),
    )).resolves.toMatchObject({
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

    await withReplicaFixtureWrites(database, async () => {
      await database.query(
        'delete from workshop_submissions where submission_id = $1',
        [ids.submission],
      );
      await database.query(
        'delete from workshop_validation_runs where validation_run_id = $1',
        [ids.newerValidation],
      );
      await database.query(`
        update workshop_package_version_workflows
        set status = 'draft' where work_item_id = $1
      `, [ids.activeWorkItem]);
      await database.query(`
        update workshop_authoring_drafts
        set frozen_at = null where draft_id = $1
      `, [ids.activeDraft]);
    });

    const changedCatalogReadModel = createReadModel({
      validationCatalog: createStaticWorkshopValidationCatalogPort({
        ...createTrustedCatalogFixture(),
        cardManifests: createTrustedCatalogFixture().cardManifests.map((manifest) => ({
          ...manifest,
          cardManifestHash: `sha256:${'b'.repeat(64)}`,
        })),
      }),
    });
    await expect(inTransaction(
      (transaction) => changedCatalogReadModel.readEditorShell(
        transaction,
        owner,
        ids.activeDraft,
      ),
    )).resolves.toMatchObject({
      validation: {
        staleReasons: ['ruleset_changed', 'catalog_changed'],
        isStale: true,
        canSubmit: false,
      },
    });

    const edited = encodeAuthoringDraftForStorage({
      ...draft,
      summary: 'Edited after the latest validation run.',
    });
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_authoring_drafts set
          revision = 8, content_envelope = $1::jsonb, content_hash = $2,
          payload_bytes = $3, base_content_hash = $2, base_payload_bytes = $3,
          updated_at = '2026-07-19T05:00:00Z'
        where draft_id = $4
      `, [
        JSON.stringify(edited.envelope),
        edited.contentHash,
        edited.payloadBytes,
        ids.activeDraft,
      ]);
    });

    await expect(inTransaction(
      (transaction) => readModel.readEditorShell(transaction, owner, ids.activeDraft),
    )).resolves.toMatchObject({
      draft: { revision: 8 },
      validation: {
        status: 'completed',
        revision: 7,
        matchesDraftRevision: false,
      },
    });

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
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_validation_runs set
          status = 'failed', report_envelope = $1::jsonb, report_hash = $2,
          error_count = null, warning_count = null, info_count = null,
          submission_candidate_envelope = null, submission_content_hash = null,
          submission_payload_bytes = null
        where validation_run_id = $3
      `, [
        JSON.stringify(failedReport.envelope),
        failedReport.reportHash,
        ids.validationRun,
      ]);
    });
    await expect(inTransaction(
      (transaction) => readModel.readEditorShell(transaction, owner, ids.activeDraft),
    )).resolves.toMatchObject({
      validation: {
        status: 'failed',
        failure: { failedRuleId: 'test.rule' },
      },
    });

    await withReplicaFixtureWrites(database, () => database.query(`
      update workshop_validation_runs set report_envelope = $1::jsonb
      where validation_run_id = $2
    `, [JSON.stringify({ schemaVersion: 1, data: {} }), ids.validationRun]));
    await expect(inTransaction((transaction) => readModel.readEditorShell(
      transaction, owner, ids.activeDraft,
    ))).rejects.toMatchObject({
      code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED', cause: expect.any(Error),
    });

    await withReplicaFixtureWrites(database, () => database.query(`
      update workshop_validation_snapshots
      set content_envelope = jsonb_set(content_envelope, '{data,revision}', 'null')
      where snapshot_id = $1
    `, [ids.snapshot]));
    await expect(inTransaction((transaction) => readModel.readEditorShell(
      transaction, owner, ids.activeDraft,
    ))).rejects.toMatchObject({
      code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED',
      cause: { code: 'SNAPSHOT_LINEAGE_MISMATCH' },
    });
    await withReplicaFixtureWrites(database, () => database.query(`
      update workshop_validation_snapshots set content_envelope = $1::jsonb
      where snapshot_id = $2
    `, [JSON.stringify(encodedSnapshot.envelope), ids.snapshot]));

    const mismatchedReport = encodeValidationExecutionReport({
      ...failedReport.envelope.data,
      catalogHash: 'a'.repeat(64),
    });
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_validation_runs
        set report_envelope = $1::jsonb, report_hash = $2
        where validation_run_id = $3
      `, [
        JSON.stringify(mismatchedReport.envelope),
        mismatchedReport.reportHash,
        ids.validationRun,
      ]);
    });
    await expect(inTransaction(
      (transaction) => readModel.readEditorShell(transaction, owner, ids.activeDraft),
    )).rejects.toMatchObject({ code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED' });
    await expect(inTransaction(
      (transaction) => readModel.readEditorBasic(transaction, owner, ids.activeDraft),
    )).resolves.toMatchObject({
      revision: 8,
      summary: 'Edited after the latest validation run.',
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
    const detailsHash = sha256CanonicalJson(details).sha256;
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
          detailsHash: invalid === 'hash' ? 'a'.repeat(64) : sha256CanonicalJson(details).sha256,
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
    const current = await database.query<{ content_envelope: unknown }>(`
      select content_envelope from workshop_authoring_drafts where draft_id = $1
    `, [ids.activeDraft], { rowMode: 'object' });
    const invalidEnvelope = {
      ...(current.rows[0]?.content_envelope as Record<string, unknown>),
      data: {},
    };
    const canonical = requireCanonicalJson(invalidEnvelope);
    const hash = createHash('sha256').update(canonical, 'utf8').digest('hex');
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_authoring_drafts
        set content_envelope = $1::jsonb, content_hash = $2, payload_bytes = $3,
            base_content_hash = $2, base_payload_bytes = $3
        where draft_id = $4
      `, [invalidEnvelope, hash, Buffer.byteLength(canonical, 'utf8'), ids.activeDraft]);
    });

    const failure = await inTransaction(
      (transaction) => readModel.readEditorShell(transaction, owner, ids.activeDraft),
    ).catch((error: unknown) => error);
    expect(readWorkshopFailurePhase(failure)).toEqual({
      phase: 'draft_projection', durationMs: expect.any(Number), classification: 'schema_validation',
    });
  });

  it('bounds the final serialized section response after JSON escaping', async () => {
    const escapedDraft = authoringDraftDataSchema.parse({
      ...createValidationFixtureDraft(),
      entries: {},
      ordering: { openingPresetOrder: [], worldbookOrder: [], regexOrder: [], styleOrder: [], scriptOrder: [] },
      readme: '"'.repeat(2 * 1024 * 1024),
    });
    const encoded = encodeAuthoringDraftForStorage(escapedDraft);
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_authoring_drafts set
          content_envelope = $1::jsonb, content_hash = $2, payload_bytes = $3,
          base_content_hash = $2, base_payload_bytes = $3
        where draft_id = $4
      `, [
        JSON.stringify(encoded.envelope),
        encoded.contentHash,
        encoded.payloadBytes,
        ids.activeDraft,
      ]);
    });

    await expect(inTransaction(
      (transaction) => readModel.readEditorShell(transaction, owner, ids.activeDraft),
    )).resolves.toMatchObject({ contentSummary: { hasReadme: true } });
    await expect(inTransaction(
      (transaction) => readModel.readReadme(transaction, owner, ids.activeDraft),
    )).rejects.toMatchObject({ code: 'AUTHORING_SECTION_TOO_LARGE' });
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
