import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopModerationAuditCodec } from '@daoyuan/workshop-governance/moderation/domain';
import {
  registrySnapshotPublicationSourceCodec,
} from '@daoyuan/registry/domain/snapshot-publication';
import {
  createDrizzleRegistryPublicationPersistence,
} from '@daoyuan/registry/server/publication/drizzle-persistence';
import {
  registryPublicationFailureCodec,
  type RegistryAvailabilityGovernanceProducer,
} from '@daoyuan/registry/server/publication';
import {
  withReplicaFixtureWrites,
  createWorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';

import { createDrizzleWorkshopModerationPersistence } from '@daoyuan/workshop-governance/moderation/server/drizzle-persistence';
import { listWorkshopPublishedPackages } from '@daoyuan/workshop-governance/moderation/server/package-governance';
import {
  restoreWorkshopPackage,
  softDeleteWorkshopPackage,
} from './moderation-commands';

const ids = {
  owner: '019b1022-8a8e-7a86-96e8-3d458ac39101',
  moderator: '019b1022-8a8e-7a86-96e8-3d458ac39102',
  roleGrant: '019b1022-8a8e-7a86-96e8-3d458ac39103',
  publishedPackage: '019b1022-8a8e-7a86-96e8-3d458ac39104',
  unpublishedPackage: '019b1022-8a8e-7a86-96e8-3d458ac39105',
  markerOnlyPackage: '019b1022-8a8e-7a86-96e8-3d458ac3910f',
  release: '019b1022-8a8e-7a86-96e8-3d458ac39106',
  publication: '019b1022-8a8e-7a86-96e8-3d458ac39107',
  build: '019b1022-8a8e-7a86-96e8-3d458ac39108',
  decision: '019b1022-8a8e-7a86-96e8-3d458ac39109',
  submission: '019b1022-8a8e-7a86-96e8-3d458ac3910a',
  workItem: '019b1022-8a8e-7a86-96e8-3d458ac3910b',
  snapshot: '019b1022-8a8e-7a86-96e8-3d458ac3910c',
  validationRun: '019b1022-8a8e-7a86-96e8-3d458ac3910d',
  artifactObject: '019b1022-8a8e-7a86-96e8-3d458ac3910e',
  auditDeleteOne: '019b1022-8a8e-7a86-96e8-3d458ac39111',
  auditDeleteTwo: '019b1022-8a8e-7a86-96e8-3d458ac39112',
  auditRestoreOne: '019b1022-8a8e-7a86-96e8-3d458ac39113',
  auditRestoreTwo: '019b1022-8a8e-7a86-96e8-3d458ac39114',
  auditExtra: '019b1022-8a8e-7a86-96e8-3d458ac39115',
  dlcPackage: '019b1022-8a8e-7a86-96e8-3d458ac39116',
  dlcRelease: '019b1022-8a8e-7a86-96e8-3d458ac39117',
  dlcPublication: '019b1022-8a8e-7a86-96e8-3d458ac39118',
  dlcBuild: '019b1022-8a8e-7a86-96e8-3d458ac39119',
  dlcDecision: '019b1022-8a8e-7a86-96e8-3d458ac3911a',
  dlcSubmission: '019b1022-8a8e-7a86-96e8-3d458ac3911b',
  dlcWorkItem: '019b1022-8a8e-7a86-96e8-3d458ac3911c',
  dlcSnapshot: '019b1022-8a8e-7a86-96e8-3d458ac3911d',
  dlcValidationRun: '019b1022-8a8e-7a86-96e8-3d458ac3911e',
  dlcArtifactObject: '019b1022-8a8e-7a86-96e8-3d458ac3911f',
  registryPendingRequest: '019b1022-8a8e-7a86-96e8-3d458ac39120',
  registryRunningRequest: '019b1022-8a8e-7a86-96e8-3d458ac39121',
  registryReadySnapshot: '019b1022-8a8e-7a86-96e8-3d458ac39122',
  registryReadyIndexObject: '019b1022-8a8e-7a86-96e8-3d458ac39123',
  registryFailedRequest: '019b1022-8a8e-7a86-96e8-3d458ac39124',
  registryFailedSnapshot: '019b1022-8a8e-7a86-96e8-3d458ac39125',
  registryFailedIndexObject: '019b1022-8a8e-7a86-96e8-3d458ac39126',
  laterRelease: '019b1022-8a8e-7a86-96e8-3d458ac39127',
  laterPublication: '019b1022-8a8e-7a86-96e8-3d458ac39128',
  laterBuild: '019b1022-8a8e-7a86-96e8-3d458ac39129',
  laterArtifactObject: '019b1022-8a8e-7a86-96e8-3d458ac3912a',
  mutationDelete: '019b1022-8a8e-7a86-96e8-3d458ac39201',
  mutationRestore: '019b1022-8a8e-7a86-96e8-3d458ac39202',
  mutationSecond: '019b1022-8a8e-7a86-96e8-3d458ac39203',
} as const;

const ownerPublisherId = `pub_v1_${'a'.repeat(32)}`;
const moderatorPublisherId = `pub_v1_${'b'.repeat(32)}`;
const packageId = `mod:${ownerPublisherId}.snow`;
const dlcPackageId = 'dlc:daoyuan.official';
const hash = 'a'.repeat(64);
const registryIndexHash = 'b'.repeat(64);
const registryArtifactHash = 'c'.repeat(64);
const registryDocumentHash = 'd'.repeat(64);

const registryPublisher = {
  publisherId: ownerPublisherId,
  currentDisplayName: 'Owner',
  currentAvatarUrl: null,
} as const;
const registryRelease = {
  version: '1.0.0',
  availability: 'available' as const,
  displayName: 'Snow',
  summary: 'Snow package',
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
    pathname:
      `packages/${ids.publishedPackage}/releases/1.0.0/release-document.json`,
    sha256: registryDocumentHash,
    byteLength: 256,
    mediaType: 'application/json' as const,
  },
  artifact: {
    sha256: registryArtifactHash,
    byteLength: 1_024,
    mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
  },
};

const registryReleaseSourceEnvelope = registrySnapshotPublicationSourceCodec.encode({
  kind: 'release_published',
  releasePublicationId: ids.publication,
  plannedReleaseId: ids.release,
  package: {
    packageRecordId: ids.publishedPackage,
    packageId,
    type: 'mod',
    publisher: registryPublisher,
  },
  release: registryRelease,
  targetPackage: {
    packageId,
    type: 'mod',
    availability: 'available',
    publisher: registryPublisher,
    releases: [registryRelease],
  },
  publisherAuthority: {
    type: 'mod',
    publisher: {
      publisherId: ownerPublisherId,
      publicProjectionRevision: 0,
      publicProjectionChangedAt: '2026-07-19T00:00:00.000Z',
    },
  },
});

const registryFailureEnvelope = registryPublicationFailureCodec.encode({
  code: 'REGISTRY_PUBLICATION_ABORTED',
  phase: 'reconcile',
  retryable: false,
});

function canonicalHash(value: unknown): string {
  return createHash('sha256')
    .update(requireCanonicalJson(value), 'utf8')
    .digest('hex');
}

const registryReleaseSourceHash = canonicalHash(registryReleaseSourceEnvelope);
const registryFailureHash = canonicalHash(registryFailureEnvelope);
const registryCoreInputEnvelope = {
  schemaVersion: 1,
  data: {
    configuration: 'configured',
    plannedReleaseId: ids.release,
    sourceLineage: {
      releasePublicationId: ids.publication,
      approvalDecisionId: ids.decision,
      submissionId: ids.submission,
      packageRecordId: ids.publishedPackage,
      workItemId: ids.workItem,
      snapshotId: ids.snapshot,
      snapshotHash: hash,
      validationRunId: ids.validationRun,
      rulesetVersion: 'rules-v1',
      reportHash: hash,
      contentHash: hash,
      packageId,
      version: '1.0.0',
      baseReleaseId: null,
    },
    approvalCatalog: {
      schemaVersion: 1,
      data: { cardManifests: [], packages: [] },
    },
    approvalCatalogHash: hash,
  },
} as const;

const moderator: WorkshopActor = {
  profileId: ids.moderator,
  publisherId: moderatorPublisherId,
  status: 'active',
  roles: ['moderator'],
};
const ordinaryPublisher: WorkshopActor = {
  ...moderator,
  roles: [],
};
const bannedModerator: WorkshopActor = {
  ...moderator,
  status: 'banned',
};

let testDatabase: WorkshopPGliteTestDatabase;
let database: WorkshopPGliteTestDatabase['database'];
let observedTimes: Date[];
let mutationSequence: number;
let registryReservationCalls: string[];
let registryPrepareCalls: string[];
let registryPrepareFailure: Error | null;

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((workshopDatabase) => workshopDatabase.transaction(operation));
}

function moderation() {
  const options = {
    persistence: createDrizzleWorkshopModerationPersistence(
      recordingRegistryGovernanceProducer(),
    ),
    now: () => observedTimes.shift() ?? new Date('2026-07-19T06:00:00.000Z'),
  };
  return Object.freeze({
    softDeletePackage: (
      actor: WorkshopActor,
      transaction: WorkshopDatabaseTransaction,
      command: unknown,
    ) => softDeleteWorkshopPackage(actor, transaction, command, options),
    restorePackage: (
      actor: WorkshopActor,
      transaction: WorkshopDatabaseTransaction,
      command: unknown,
    ) => restoreWorkshopPackage(actor, transaction, command, options),
  });
}

function recordingRegistryGovernanceProducer(): RegistryAvailabilityGovernanceProducer<
  WorkshopDatabaseTransaction
> {
  const publication = createDrizzleRegistryPublicationPersistence();
  return Object.freeze({
    async lockPackageWithdrawalReservation(
      transaction: WorkshopDatabaseTransaction,
      packageRecordId: string,
    ) {
      registryReservationCalls.push(packageRecordId);
      return publication.lockPackageWithdrawalReservation(transaction, {
        packageRecordId,
        environment: 'preview',
        trustDomain: 'preview',
      });
    },

    async prepareCurrentPackageAvailability(
      _transaction: WorkshopDatabaseTransaction,
      packageRecordId: string,
    ) {
      registryPrepareCalls.push(packageRecordId);
      if (registryPrepareFailure !== null) throw registryPrepareFailure;
      return {
        requestId: ids.registryPendingRequest,
        kind: 'package_withdrawn' as const,
        status: 'pending' as const,
      };
    },

    async prepareCurrentReleaseAvailability(
      _transaction: WorkshopDatabaseTransaction,
      _input: Readonly<{ packageRecordId: string; releaseId: string }>,
    ) {
      throw new Error('Release availability is outside moderation persistence');
    },

    async prepareCurrentPublisherProfile(
      _transaction: WorkshopDatabaseTransaction,
      _publisherId: string,
    ) {
      throw new Error('Publisher projection is outside moderation persistence');
    },
  });
}

function nextMutationId(): string {
  mutationSequence += 1;
  return `019b1022-8a8e-7a86-96e8-3d458ac393${mutationSequence
    .toString(16)
    .padStart(2, '0')}`;
}

function deleteCommand(
  packageRecordId: string = ids.publishedPackage,
  reason = 'Policy violation',
  expectedAvailabilityUpdatedAt = '2026-07-19T00:00:00.000Z',
  expectedAvailabilityRevision = 0,
) {
  return {
    schemaVersion: 1 as const,
    data: {
      mutationId: nextMutationId(),
      packageRecordId,
      expectedAvailability: 'available' as const,
      expectedAvailabilityRevision,
      expectedAvailabilityUpdatedAt,
      reason,
    },
  };
}

function restoreCommand(
  expectedAvailabilityUpdatedAt: string,
  reason = 'Appeal accepted',
  expectedAvailabilityRevision = 1,
) {
  return {
    schemaVersion: 1 as const,
    data: {
      mutationId: nextMutationId(),
      packageRecordId: ids.publishedPackage,
      expectedAvailability: 'withdrawn' as const,
      expectedAvailabilityRevision,
      expectedAvailabilityUpdatedAt,
      reason,
    },
  };
}

function deleteCommandV1(input: Readonly<{
  mutationId?: string;
  packageRecordId?: string;
  expectedAvailabilityRevision?: number;
  expectedAvailabilityUpdatedAt?: string;
  reason?: string;
}> = {}) {
  return {
    schemaVersion: 1 as const,
    data: {
      mutationId: input.mutationId ?? ids.mutationDelete,
      packageRecordId: input.packageRecordId ?? ids.publishedPackage,
      expectedAvailability: 'available' as const,
      expectedAvailabilityRevision: input.expectedAvailabilityRevision ?? 0,
      expectedAvailabilityUpdatedAt: input.expectedAvailabilityUpdatedAt
        ?? '2026-07-19T00:00:00.000Z',
      reason: input.reason ?? 'Policy violation',
    },
  };
}

function restoreCommandV1(input: Readonly<{
  mutationId?: string;
  packageRecordId?: string;
  expectedAvailabilityRevision: number;
  expectedAvailabilityUpdatedAt: string;
  reason?: string;
}>) {
  return {
    schemaVersion: 1 as const,
    data: {
      mutationId: input.mutationId ?? ids.mutationRestore,
      packageRecordId: input.packageRecordId ?? ids.publishedPackage,
      expectedAvailability: 'withdrawn' as const,
      expectedAvailabilityRevision: input.expectedAvailabilityRevision,
      expectedAvailabilityUpdatedAt: input.expectedAvailabilityUpdatedAt,
      reason: input.reason ?? 'Appeal accepted',
    },
  };
}

async function readPackage() {
  const result = await database.query<{
    deleted_at: Date | null;
    deleted_by_profile_id: string | null;
  }>(`
    select deleted_at, deleted_by_profile_id
    from workshop_packages
    where package_record_id = $1
  `, [ids.publishedPackage], { rowMode: 'object' });
  return result.rows[0]!;
}

async function readPackageAvailability(
  packageRecordId: string = ids.publishedPackage,
) {
  const result = await database.query<{
    deleted_at: Date | null;
    deleted_by_profile_id: string | null;
    availability_revision: number;
    availability_updated_at: Date;
    updated_at: Date;
  }>(`
    select deleted_at, deleted_by_profile_id,
      availability_revision::int, availability_updated_at, updated_at
    from workshop_packages
    where package_record_id = $1
  `, [packageRecordId], { rowMode: 'object' });
  return result.rows[0]!;
}

async function readAudits() {
  const result = await database.query<{
    event_type: string;
    actor_profile_id: string;
    details_envelope: unknown;
  }>(`
    select event_type, actor_profile_id, details_envelope
    from workshop_package_audit_events
    where package_record_id = $1
    order by occurred_at, event_id
  `, [ids.publishedPackage], { rowMode: 'object' });
  return result.rows;
}

type RegistryReleaseReservationState =
  | 'pending'
  | 'running_ready'
  | 'failed_failed';

async function seedRegistryReleaseReservation(
  state: RegistryReleaseReservationState,
): Promise<void> {
  const requestId = state === 'pending'
    ? ids.registryPendingRequest
    : state === 'running_ready'
      ? ids.registryRunningRequest
      : ids.registryFailedRequest;
  const generation = state === 'failed_failed' ? 2 : 1;

  await database.exec('set session_replication_role = replica');
  try {
    const coreStatus = state === 'failed_failed'
      ? 'failed'
      : state === 'running_ready'
        ? 'running'
        : 'pending';
    await database.query(`
      insert into workshop_release_publications (
        release_publication_id, approval_decision_id, submission_id,
        package_record_id, version, planned_release_id, status,
        input_envelope, input_hash, active_attempt_id
      ) values (
        $1, $2, $3, $4, '1.0.0', $5, $6, $7::jsonb, $8, $9
      )
    `, [
      ids.publication,
      ids.decision,
      ids.submission,
      ids.publishedPackage,
      ids.release,
      coreStatus,
      JSON.stringify(registryCoreInputEnvelope),
      hash,
      state === 'running_ready' ? ids.decision : null,
    ]);
    await database.query(`
      insert into workshop_registry_publication_requests (
        request_id, environment, trust_domain, kind, idempotency_key,
        package_record_id, release_publication_id, planned_release_id,
        source_availability_revision, source_changed_at, source_envelope,
        source_hash, status, allocated_generation,
        failure_envelope, failure_hash, completed_at, created_at, updated_at
      ) values (
        $1, 'preview', 'preview', 'release_published', $2,
        $3, $4, $5, 0, '2026-07-19T00:00:00Z', $6::jsonb,
        $7, $8, $9, $10::jsonb, $11, $12, '2026-07-19T00:00:00Z', $13
      )
    `, [
      requestId,
      `release:${ids.publication}:${state}`,
      ids.publishedPackage,
      ids.publication,
      ids.release,
      JSON.stringify(registryReleaseSourceEnvelope),
      registryReleaseSourceHash,
      state === 'pending' ? 'pending' : state === 'running_ready' ? 'running' : 'failed',
      state === 'pending' ? null : generation,
      state === 'failed_failed' ? JSON.stringify(registryFailureEnvelope) : null,
      state === 'failed_failed' ? registryFailureHash : null,
      state === 'failed_failed' ? '2026-07-19T01:00:00Z' : null,
      state === 'failed_failed'
        ? '2026-07-19T01:00:00Z'
        : '2026-07-19T00:00:00Z',
    ]);

    if (state === 'pending') return;

    const indexObjectId = state === 'running_ready'
      ? ids.registryReadyIndexObject
      : ids.registryFailedIndexObject;
    const snapshotId = state === 'running_ready'
      ? ids.registryReadySnapshot
      : ids.registryFailedSnapshot;
    const indexPathname =
      `workshop-static/registry/v1/indexes/${registryIndexHash}.json`;

    await database.query(`
      insert into workshop_registry_objects (
        object_id, environment, trust_domain, store_identity, kind,
        pathname, canonical_sha256, canonical_byte_length,
        representation_sha256, representation_byte_length,
        media_type, content_encoding, status, url, etag,
        written_at, verified_at, created_at, updated_at
      ) values (
        $1, 'preview', 'preview', 'workshop-preview-blob-public', 'index',
        $2, $3, 512, $3, 512, 'application/json', null, $4, $5, $6,
        $7, $8, '2026-07-19T00:00:00Z', $9
      )
    `, [
      indexObjectId,
      indexPathname,
      registryIndexHash,
      state === 'running_ready' ? 'verified' : 'planned',
      state === 'running_ready' ? `https://preview.example/${indexPathname}` : null,
      state === 'running_ready' ? 'registry-index-etag' : null,
      state === 'running_ready' ? '2026-07-19T00:30:00Z' : null,
      state === 'running_ready' ? '2026-07-19T00:31:00Z' : null,
      state === 'running_ready'
        ? '2026-07-19T00:31:00Z'
        : '2026-07-19T01:00:00Z',
    ]);

    const descriptorEnvelope = {
      schemaVersion: 1,
      trustDomain: 'preview',
      generation: String(generation),
      createdAt: '2026-07-19T00:31:00.000Z',
      expiresAt: '2026-07-26T00:31:00.000Z',
      contentBaseUrl: 'https://preview.example/',
      indexPath: indexPathname,
      indexSha256: registryIndexHash,
      indexByteLength: 512,
      signature: {
        algorithm: 'Ed25519',
        keyId: 'preview-registry-v1',
        value: 'A'.repeat(86),
      },
    } as const;

    await database.query(`
      insert into workshop_registry_snapshots (
        snapshot_id, request_id, environment, trust_domain, generation,
        source_hash, index_object_id, status, descriptor_envelope, descriptor_hash,
        objects_verified_at, failed_at,
        failure_envelope, failure_hash, recorded_at, updated_at
      ) values (
        $1, $2, 'preview', 'preview', $3, $4, $5, $6,
        $7::jsonb, $8, $9, $10,
        $11::jsonb, $12, '2026-07-19T00:00:00Z', $13
      )
    `, [
      snapshotId,
      requestId,
      generation,
      registryReleaseSourceHash,
      indexObjectId,
      state === 'running_ready' ? 'ready' : 'failed',
      state === 'running_ready' ? JSON.stringify(descriptorEnvelope) : null,
      state === 'running_ready' ? canonicalHash(descriptorEnvelope) : null,
      state === 'running_ready' ? '2026-07-19T00:31:00Z' : null,
      state === 'failed_failed' ? '2026-07-19T01:00:00Z' : null,
      state === 'failed_failed' ? JSON.stringify(registryFailureEnvelope) : null,
      state === 'failed_failed' ? registryFailureHash : null,
      state === 'failed_failed'
        ? '2026-07-19T01:00:00Z'
        : '2026-07-19T00:31:00Z',
    ]);
  } finally {
    await database.exec('set session_replication_role = origin');
  }
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  database = testDatabase.database;
  mutationSequence = 0;
  observedTimes = [
    new Date('2026-07-19T01:00:00.000Z'),
    new Date('2026-07-19T02:00:00.000Z'),
    new Date('2026-07-19T03:00:00.000Z'),
    new Date('2026-07-19T04:00:00.000Z'),
  ];
  registryReservationCalls = [];
  registryPrepareCalls = [];
  registryPrepareFailure = null;

  await withReplicaFixtureWrites(database, async () => {
    await database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name, public_display_name
      ) values
        ($1, $2, $3, 'owner', 'Owner', 'Owner'),
        ($4, $5, $6, 'moderator', 'Moderator', 'Moderator')
    `, [
      ids.owner,
      `dsk_v1_${'a'.repeat(64)}`,
      ownerPublisherId,
      ids.moderator,
      `dsk_v1_${'b'.repeat(64)}`,
      moderatorPublisherId,
    ]);
    await database.query(`
      insert into workshop_profile_usage (profile_id) values ($1), ($2)
    `, [ids.owner, ids.moderator]);
    await database.query(`
      insert into workshop_role_grants (
        role_grant_id, profile_id, role, grant_source, granted_by_profile_id
      ) values ($1, $2, 'moderator', 'admin', $2)
    `, [ids.roleGrant, ids.moderator]);
    await database.query(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id,
        created_by_profile_id, first_published_at, availability_revision,
        availability_updated_at, created_at, updated_at
      ) values
        ($1, 'mod', 'snow', $2, $3, $2,
          '2026-07-19T00:00:00Z', 0, '2026-07-19T00:00:00Z',
          '2026-07-19T00:00:00Z', '2026-07-19T00:00:00Z'),
        ($4, 'mod', 'rain', $2, $3, $2,
          null, 0, '2026-07-19T00:00:00Z',
          '2026-07-19T00:00:00Z', '2026-07-19T00:00:00Z'),
        ($5, 'mod', 'mist', $2, $3, $2,
          '2026-07-19T00:00:00Z', 0, '2026-07-19T00:00:00Z',
          '2026-07-19T00:00:00Z', '2026-07-19T00:00:00Z'),
        ($6, 'dlc', 'official', null, null, $2,
          '2026-07-19T01:00:00Z', 0, '2026-07-19T01:00:00Z',
          '2026-07-19T01:00:00Z', '2026-07-19T01:00:00Z')
    `, [
      ids.publishedPackage,
      ids.owner,
      ownerPublisherId,
      ids.unpublishedPackage,
      ids.markerOnlyPackage,
      ids.dlcPackage,
    ]);
    await database.query(`
      insert into workshop_package_releases (
        release_id, release_publication_id, build_id, package_record_id,
        content_hash, version, display_name, summary, tags, environment,
        manifest_envelope, manifest_hash, manifest_byte_length,
        signature_algorithm, signing_key_id, trust_domain, artifact_object_id,
        published_at
      ) values (
        $1, $2, $3, $4, $5, '1.0.0', 'Snow', 'Snow package',
        array['story']::text[], 'preview',
        '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb,
        $5, 1, 'Ed25519', 'preview-key', 'preview', $6,
        '2026-07-19T00:00:00Z'
      )
    `, [
      ids.release,
      ids.publication,
      ids.build,
      ids.publishedPackage,
      hash,
      ids.artifactObject,
    ]);
    await database.query(`
      insert into workshop_package_releases (
        release_id, release_publication_id, build_id, package_record_id,
        content_hash, version, display_name, summary, tags, environment,
        manifest_envelope, manifest_hash, manifest_byte_length,
        signature_algorithm, signing_key_id, trust_domain, artifact_object_id,
        published_at
      ) values (
        $1, $2, $3, $4, $5, '2.0.0', 'Official', 'Official package',
        array['utility']::text[], 'preview',
        '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb,
        $5, 1, 'Ed25519', 'preview-key', 'preview', $6,
        '2026-07-19T01:00:00Z'
      )
    `, [
      ids.dlcRelease,
      ids.dlcPublication,
      ids.dlcBuild,
      ids.dlcPackage,
      hash,
      ids.dlcArtifactObject,
    ]);
  });
});

afterEach(async () => {
  await testDatabase.close();
});

describe('Drizzle Workshop moderation persistence', () => {
  it('paginates MOD and ownerless DLC governance while preserving moderation CAS', async () => {
    const firstPage = await inTransaction((transaction) => (
      listWorkshopPublishedPackages(moderator, transaction, {
        search: '',
        packageType: 'all',
        deletion: 'all',
        cursor: null,
        limit: 1,
      })
    ));
    expect(firstPage).toMatchObject({
      items: [{
        packageRecordId: ids.dlcPackage,
        packageId: dlcPackageId,
        packageType: 'dlc',
        title: 'Official',
        publisherDisplayName: null,
        availability: 'available',
        availabilityRevision: 0,
        availabilityUpdatedAt: '2026-07-19T01:00:00.000Z',
        latestVersion: '2.0.0',
      }],
    });
    expect(firstPage.nextCursor).not.toBeNull();
    const secondPage = await inTransaction((transaction) => (
      listWorkshopPublishedPackages({ ...moderator, roles: ['admin'] }, transaction, {
        search: '',
        packageType: 'all',
        deletion: 'all',
        cursor: firstPage.nextCursor,
        limit: 1,
      })
    ));
    expect(secondPage.items).toEqual([
      expect.objectContaining({
        packageRecordId: ids.publishedPackage,
        packageType: 'mod',
        title: 'Snow',
        publisherDisplayName: 'Owner',
        availability: 'available',
        availabilityRevision: 0,
      }),
    ]);

    const moderationService = moderation();
    const dlc = firstPage.items[0]!;
    const deleted = await inTransaction((transaction) => (
      moderationService.softDeletePackage(moderator, transaction, {
        schemaVersion: 1,
        data: {
          mutationId: nextMutationId(),
          packageRecordId: dlc.packageRecordId,
          expectedAvailability: 'available',
          expectedAvailabilityRevision: dlc.availabilityRevision,
          expectedAvailabilityUpdatedAt: dlc.availabilityUpdatedAt,
          reason: 'Official content maintenance',
        },
      })
    ));
    const deletedOnly = await inTransaction((transaction) => (
      listWorkshopPublishedPackages(moderator, transaction, {
        search: '',
        packageType: 'dlc',
        deletion: 'deleted',
        cursor: null,
        limit: 10,
      })
    ));
    expect(deletedOnly.items).toEqual([
      expect.objectContaining({
        packageRecordId: ids.dlcPackage,
        availability: 'withdrawn',
        availabilityRevision: 1,
        availabilityUpdatedAt: deleted.mutation.state.availabilityUpdatedAt,
      }),
    ]);

    const restored = await inTransaction((transaction) => (
      moderationService.restorePackage(moderator, transaction, {
        schemaVersion: 1,
        data: {
          mutationId: nextMutationId(),
          packageRecordId: ids.dlcPackage,
          expectedAvailability: 'withdrawn',
          expectedAvailabilityRevision: deleted.mutation.state.availabilityRevision,
          expectedAvailabilityUpdatedAt: deleted.mutation.state.availabilityUpdatedAt,
          reason: 'Official content restored',
        },
      })
    ));
    expect(restored.mutation.state).toMatchObject({
      availability: 'available',
      availabilityRevision: 2,
      deletedAt: null,
    });
    await expect(inTransaction((transaction) => (
      moderationService.softDeletePackage(moderator, transaction, {
        schemaVersion: 1,
        data: {
          mutationId: nextMutationId(),
          packageRecordId: ids.dlcPackage,
          expectedAvailability: 'available',
          expectedAvailabilityRevision: dlc.availabilityRevision,
          expectedAvailabilityUpdatedAt: dlc.availabilityUpdatedAt,
          reason: 'Stale moderation state',
        },
      })
    ))).rejects.toMatchObject({ code: 'PACKAGE_STATE_CONFLICT' });
  });

  it('names works by their latest release and publisher and searches those names', async () => {
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        insert into workshop_package_releases (
          release_id, release_publication_id, build_id, package_record_id,
          content_hash, version, display_name, summary, tags, environment,
          manifest_envelope, manifest_hash, manifest_byte_length,
          signature_algorithm, signing_key_id, trust_domain, artifact_object_id,
          published_at
        ) values (
          $1, $2, $3, $4, $5, '1.1.0', 'Peak 50%', 'Snow package',
          array['story']::text[], 'preview',
          '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb,
          $5, 1, 'Ed25519', 'preview-key', 'preview', $6,
          '2026-07-19T02:00:00Z'
        )
      `, [
        ids.laterRelease,
        ids.laterPublication,
        ids.laterBuild,
        ids.publishedPackage,
        hash,
        ids.laterArtifactObject,
      ]);
    });
    const list = (search: string) => inTransaction((transaction) => (
      listWorkshopPublishedPackages(moderator, transaction, {
        search,
        packageType: 'all',
        deletion: 'all',
        cursor: null,
        limit: 10,
      })
    ));
    expect((await list('')).items).toEqual([
      expect.objectContaining({
        packageId: dlcPackageId,
        title: 'Official',
        publisherDisplayName: null,
        latestVersion: '2.0.0',
        releaseCount: 1,
      }),
      expect.objectContaining({
        packageId,
        title: 'Peak 50%',
        publisherDisplayName: 'Owner',
        latestVersion: '1.1.0',
        releaseCount: 2,
      }),
    ]);
    const matches = async (search: string) => (await list(search)).items
      .map((item) => item.packageId);
    expect(await matches('PEAK')).toEqual([packageId]);
    expect(await matches('owner')).toEqual([packageId]);
    expect(await matches('daoyuan.off')).toEqual([dlcPackageId]);
    expect(await matches('50%')).toEqual([packageId]);
    expect(await matches('5_%')).toEqual([]);
  });

  it('soft-deletes and restores a published package with canonical audit history', async () => {
    const service = moderation();
    const deleteInput = deleteCommand();
    const deleted = await inTransaction((transaction) => service.softDeletePackage(
      moderator,
      transaction,
      deleteInput,
    ));
    expect(deleted.mutation).toMatchObject({
      sourceCommandSchemaVersion: 1,
      mutationId: deleteInput.data.mutationId,
      changed: true,
      state: {
        packageRecordId: ids.publishedPackage,
        packageId,
        deletedAt: '2026-07-19T01:00:00.000Z',
        deletedByProfileId: ids.moderator,
      },
    });

    const repeatedDelete = await inTransaction((transaction) => service.softDeletePackage(
      moderator,
      transaction,
      deleteInput,
    ));
    expect(repeatedDelete.mutation).toEqual(deleted.mutation);
    expect(repeatedDelete.registryRequestId).toBeNull();

    const restoreInput = restoreCommand(deleted.mutation.state.deletedAt!);
    const restored = await inTransaction((transaction) => service.restorePackage(
      moderator,
      transaction,
      restoreInput,
    ));
    expect(restored.mutation).toMatchObject({
      sourceCommandSchemaVersion: 1,
      mutationId: restoreInput.data.mutationId,
      changed: true,
      state: { deletedAt: null, deletedByProfileId: null },
    });
    const repeatedRestore = await inTransaction((transaction) => service.restorePackage(
      moderator,
      transaction,
      restoreInput,
    ));
    expect(repeatedRestore.mutation).toEqual(restored.mutation);
    expect(repeatedRestore.registryRequestId).toBeNull();

    expect(await readPackage()).toEqual({
      deleted_at: null,
      deleted_by_profile_id: null,
    });
    const audits = await readAudits();
    expect(audits).toHaveLength(2);
    expect(audits.map(({ event_type }) => event_type)).toEqual([
      'package_soft_deleted',
      'package_restored',
    ]);
    expect(audits.every(({ actor_profile_id }) => actor_profile_id === ids.moderator))
      .toBe(true);
    const auditDetails = audits.map(({ details_envelope }) => (
      workshopModerationAuditCodec.decode(details_envelope).data
    ));
    expect(auditDetails).toEqual([
      expect.objectContaining({
        sourceAuditSchemaVersion: 1,
        eventId: deleteInput.data.mutationId,
        action: 'soft_delete',
        commandLineage: {
          sourceCommandSchemaVersion: 1,
          mutationId: deleteInput.data.mutationId,
          expectedAvailability: 'available',
          expectedAvailabilityRevision: 0,
          expectedAvailabilityUpdatedAt: '2026-07-19T00:00:00.000Z',
        },
        actor: { profileId: ids.moderator },
        target: { packageRecordId: ids.publishedPackage, packageId },
        before: expect.objectContaining({
          availability: 'available',
          availabilityRevision: 0,
          availabilityUpdatedAt: '2026-07-19T00:00:00.000Z',
          deletedAt: null,
          deletedByProfileId: null,
        }),
        after: expect.objectContaining({
          availability: 'withdrawn',
          availabilityRevision: 1,
          availabilityUpdatedAt: '2026-07-19T01:00:00.000Z',
          deletedAt: '2026-07-19T01:00:00.000Z',
          deletedByProfileId: ids.moderator,
        }),
        reason: 'Policy violation',
      }),
      expect.objectContaining({
        sourceAuditSchemaVersion: 1,
        eventId: restoreInput.data.mutationId,
        action: 'restore',
        commandLineage: {
          sourceCommandSchemaVersion: 1,
          mutationId: restoreInput.data.mutationId,
          expectedAvailability: 'withdrawn',
          expectedAvailabilityRevision: 1,
          expectedAvailabilityUpdatedAt: '2026-07-19T01:00:00.000Z',
        },
        actor: { profileId: ids.moderator },
        target: { packageRecordId: ids.publishedPackage, packageId },
        before: expect.objectContaining({
          availability: 'withdrawn',
          availabilityRevision: 1,
          availabilityUpdatedAt: '2026-07-19T01:00:00.000Z',
          deletedAt: '2026-07-19T01:00:00.000Z',
          deletedByProfileId: ids.moderator,
        }),
        after: expect.objectContaining({
          availability: 'available',
          availabilityRevision: 2,
          availabilityUpdatedAt: '2026-07-19T02:00:00.000Z',
          deletedAt: null,
          deletedByProfileId: null,
        }),
        reason: 'Appeal accepted',
      }),
    ]);
    await expect(database.query<{ count: number }>(`
      select count(*)::int as count from workshop_package_releases
      where package_record_id = $1
    `, [ids.publishedPackage], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [{ count: 1 }],
    });
  });

  it('purely replays the exact current outcome after response loss and a later ABA cycle', async () => {
    const service = moderation();
    const command = deleteCommandV1();
    const deleted = await inTransaction((transaction) => service.softDeletePackage(
      moderator,
      transaction,
      command,
    ));
    expect(deleted.mutation).toMatchObject({
      sourceCommandSchemaVersion: 1,
      mutationId: ids.mutationDelete,
      changed: true,
      state: {
        availability: 'withdrawn',
        availabilityRevision: 1,
        availabilityUpdatedAt: '2026-07-19T01:00:00.000Z',
      },
    });

    registryPrepareFailure = new Error('Terminal Registry failure must not affect replay');
    const replayedDelete = await inTransaction((transaction) => service.softDeletePackage(
      moderator,
      transaction,
      command,
    ));
    expect(replayedDelete.mutation).toEqual(deleted.mutation);
    expect(replayedDelete.registryRequestId).toBeNull();
    expect(registryPrepareCalls).toEqual([ids.publishedPackage]);
    registryPrepareFailure = null;

    const restored = await inTransaction((transaction) => service.restorePackage(
      moderator,
      transaction,
      restoreCommandV1({
        expectedAvailabilityRevision: deleted.mutation.state.availabilityRevision,
        expectedAvailabilityUpdatedAt: deleted.mutation.state.availabilityUpdatedAt,
      }),
    ));
    expect(restored.mutation).toMatchObject({
      sourceCommandSchemaVersion: 1,
      mutationId: ids.mutationRestore,
      changed: true,
      state: {
        availability: 'available',
        availabilityRevision: 2,
        availabilityUpdatedAt: '2026-07-19T02:00:00.000Z',
      },
    });

    const replayedAfterAba = await inTransaction((transaction) => (
      service.softDeletePackage(moderator, transaction, command)
    ));
    expect(replayedAfterAba.mutation).toEqual(deleted.mutation);
    expect(replayedAfterAba.registryRequestId).toBeNull();
    expect(registryReservationCalls).toEqual([
      ids.publishedPackage,
      ids.publishedPackage,
    ]);
    expect(registryPrepareCalls).toEqual([
      ids.publishedPackage,
      ids.publishedPackage,
    ]);
    expect(await readPackageAvailability()).toMatchObject({
      deleted_at: null,
      deleted_by_profile_id: null,
      availability_revision: 2,
      availability_updated_at: new Date('2026-07-19T02:00:00.000Z'),
    });
    expect(await readAudits()).toHaveLength(2);
  });

  it('converges concurrent exact current retries on one transition and audit', async () => {
    const service = moderation();
    const command = deleteCommandV1();
    const [first, second] = await Promise.all([
      inTransaction((transaction) => service.softDeletePackage(
        moderator,
        transaction,
        command,
      )),
      inTransaction((transaction) => service.softDeletePackage(
        moderator,
        transaction,
        command,
      )),
    ]);

    expect(first.mutation).toEqual(second.mutation);
    expect(new Set([first.registryRequestId, second.registryRequestId])).toEqual(
      new Set([ids.registryPendingRequest, null]),
    );
    expect(first.mutation).toMatchObject({
      mutationId: ids.mutationDelete,
      changed: true,
      state: { availabilityRevision: 1 },
    });
    expect(await readAudits()).toHaveLength(1);
  });

  it('allows only one current command to consume the same availability token', async () => {
    const service = moderation();
    const outcomes = await Promise.allSettled([
      inTransaction((transaction) => service.softDeletePackage(
        moderator,
        transaction,
        deleteCommandV1({ mutationId: ids.mutationDelete, reason: 'First report' }),
      )),
      inTransaction((transaction) => service.softDeletePackage(
        moderator,
        transaction,
        deleteCommandV1({ mutationId: ids.mutationSecond, reason: 'Second report' }),
      )),
    ]);

    expect(outcomes.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.find(({ status }) => status === 'rejected')).toMatchObject({
      status: 'rejected',
      reason: { code: 'PACKAGE_STATE_CONFLICT' },
    });
    expect(await readAudits()).toHaveLength(1);
  });

  it.each([
    ['banned', `
      update workshop_publisher_profiles set status = 'banned' where profile_id = $1
    `],
    ['revoked', `
      update workshop_role_grants
      set revoked_at = statement_timestamp(), revoked_by_profile_id = $1
      where profile_id = $1
    `],
  ])('rechecks a moderator %s after identity resolved them, under the actor lock', async (_change, change) => {
    await database.query(change, [ids.moderator]);

    await expect(inTransaction((transaction) => moderation().softDeletePackage(
      moderator,
      transaction,
      deleteCommandV1(),
    ))).rejects.toMatchObject({ code: 'PACKAGE_NOT_FOUND' });

    expect(await readAudits()).toHaveLength(0);
    expect(registryPrepareCalls).toEqual([]);
    expect(await readPackageAvailability()).toMatchObject({ deleted_at: null });
  });

  it('rejects reuse of a current mutation ID across command identities', async () => {
    const service = moderation();
    const command = deleteCommandV1();
    const deleted = await inTransaction((transaction) => service.softDeletePackage(
      moderator,
      transaction,
      command,
    ));
    const otherModerator: WorkshopActor = {
      profileId: ids.owner,
      publisherId: ownerPublisherId,
      status: 'active',
      roles: ['moderator'],
    };
    await database.query(`
      insert into workshop_role_grants (
        role_grant_id, profile_id, role, grant_source, granted_by_profile_id
      ) values ('019b1022-8a8e-7a86-96e8-3d458ac391ff', $1, 'moderator', 'admin', $1)
    `, [ids.owner]);
    const attempts = [
      () => inTransaction((transaction) => service.softDeletePackage(
        otherModerator,
        transaction,
        command,
      )),
      () => inTransaction((transaction) => service.restorePackage(
        moderator,
        transaction,
        restoreCommandV1({
          mutationId: ids.mutationDelete,
          expectedAvailabilityRevision: deleted.mutation.state.availabilityRevision,
          expectedAvailabilityUpdatedAt: deleted.mutation.state.availabilityUpdatedAt,
        }),
      )),
      () => inTransaction((transaction) => service.softDeletePackage(
        moderator,
        transaction,
        deleteCommandV1({
          mutationId: ids.mutationDelete,
          packageRecordId: ids.dlcPackage,
          expectedAvailabilityUpdatedAt: '2026-07-19T01:00:00.000Z',
        }),
      )),
      () => inTransaction((transaction) => service.softDeletePackage(
        moderator,
        transaction,
        deleteCommandV1({
          mutationId: ids.mutationDelete,
          reason: 'Different reason',
        }),
      )),
      () => inTransaction((transaction) => service.softDeletePackage(
        moderator,
        transaction,
        deleteCommandV1({
          mutationId: ids.mutationDelete,
          expectedAvailabilityRevision: 2,
          expectedAvailabilityUpdatedAt: deleted.mutation.state.availabilityUpdatedAt,
        }),
      )),
    ];

    for (const attempt of attempts) {
      await expect(attempt()).rejects.toMatchObject({
        code: 'MUTATION_ID_CONFLICT',
      });
    }
    expect(await readAudits()).toHaveLength(1);
  });

  it('serializes the same current mutation ID across different packages', async () => {
    const service = moderation();
    const outcomes = await Promise.allSettled([
      inTransaction((transaction) => service.softDeletePackage(
        moderator,
        transaction,
        deleteCommandV1(),
      )),
      inTransaction((transaction) => service.softDeletePackage(
        moderator,
        transaction,
        deleteCommandV1({
          packageRecordId: ids.dlcPackage,
          expectedAvailabilityUpdatedAt: '2026-07-19T01:00:00.000Z',
          reason: 'Official content maintenance',
        }),
      )),
    ]);

    expect(outcomes.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.find(({ status }) => status === 'rejected')).toMatchObject({
      status: 'rejected',
      reason: { code: 'MUTATION_ID_CONFLICT' },
    });
    const [modState, dlcState] = await Promise.all([
      readPackageAvailability(),
      readPackageAvailability(ids.dlcPackage),
    ]);
    expect(modState.availability_revision + dlcState.availability_revision).toBe(1);
    await expect(database.query<{ count: number }>(`
      select count(*)::int as count
      from workshop_package_audit_events
      where event_id = $1
    `, [ids.mutationDelete], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [{ count: 1 }],
    });
  });

  it('rejects a current replay whose audited package ID disagrees with authority', async () => {
    const command = deleteCommandV1({ mutationId: ids.mutationSecond });
    const mismatchedEnvelope = workshopModerationAuditCodec.encode({
      sourceAuditSchemaVersion: 1,
      eventId: ids.mutationSecond,
      action: 'soft_delete',
      commandLineage: {
        sourceCommandSchemaVersion: 1,
        mutationId: ids.mutationSecond,
        expectedAvailability: command.data.expectedAvailability,
        expectedAvailabilityRevision: command.data.expectedAvailabilityRevision,
        expectedAvailabilityUpdatedAt: command.data.expectedAvailabilityUpdatedAt,
      },
      actor: { profileId: ids.moderator },
      target: {
        packageRecordId: ids.publishedPackage,
        packageId: dlcPackageId,
      },
      before: {
        availability: 'available',
        availabilityRevision: 0,
        availabilityUpdatedAt: '2026-07-19T00:00:00.000Z',
        deletedAt: null,
        deletedByProfileId: null,
        updatedAt: '2026-07-19T00:00:00.000Z',
      },
      after: {
        availability: 'withdrawn',
        availabilityRevision: 1,
        availabilityUpdatedAt: '2026-07-19T01:00:00.000Z',
        deletedAt: '2026-07-19T01:00:00.000Z',
        deletedByProfileId: ids.moderator,
        updatedAt: '2026-07-19T01:00:00.000Z',
      },
      reason: command.data.reason,
    });
    await database.query(`
      insert into workshop_package_audit_events (
        event_id, package_record_id, event_type, actor_profile_id,
        details_envelope, occurred_at
      ) values ($1, $2, 'package_soft_deleted', $3, $4::jsonb,
        '2026-07-19T01:00:00Z')
    `, [
      ids.mutationSecond,
      ids.publishedPackage,
      ids.moderator,
      JSON.stringify(mismatchedEnvelope),
    ]);

    await expect(inTransaction((transaction) => moderation().softDeletePackage(
      moderator,
      transaction,
      command,
    ))).rejects.toMatchObject({ code: 'MUTATION_ID_CONFLICT' });
    expect(await readPackageAvailability()).toMatchObject({
      deleted_at: null,
      availability_revision: 0,
    });
  });

  it('uses availability tokens independently from generic package updates', async () => {
    await database.query(`
      update workshop_packages
      set updated_at = '2026-07-19T05:00:00Z'
      where package_record_id = $1
    `, [ids.publishedPackage]);

    const deleted = await inTransaction((transaction) => moderation().softDeletePackage(
      moderator,
      transaction,
      deleteCommandV1({
        expectedAvailabilityUpdatedAt: '2026-07-19T08:00:00+08:00',
      }),
    ));
    expect(deleted.mutation).toMatchObject({
      changed: true,
      state: {
        availabilityRevision: 1,
        availabilityUpdatedAt: '2026-07-19T05:00:00.001Z',
        updatedAt: '2026-07-19T05:00:00.001Z',
      },
    });
    const [audit] = await readAudits();
    expect(workshopModerationAuditCodec.decode(audit!.details_envelope).data)
      .toMatchObject({
        commandLineage: {
          sourceCommandSchemaVersion: 1,
          expectedAvailabilityUpdatedAt: '2026-07-19T08:00:00+08:00',
        },
      });
    await expect(inTransaction((transaction) => moderation().softDeletePackage(
      moderator,
      transaction,
      deleteCommandV1({
        expectedAvailabilityUpdatedAt: '2026-07-19T00:00:00.000Z',
      }),
    ))).rejects.toMatchObject({ code: 'MUTATION_ID_CONFLICT' });
  });

  it('matches current CAS timestamps at transport millisecond precision', async () => {
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_packages
        set availability_updated_at = '2026-07-19T00:00:00.000456Z',
          updated_at = '2026-07-19T00:00:00.000789Z'
        where package_record_id = $1
      `, [ids.publishedPackage]);
      await database.query(`
        update workshop_packages
        set availability_updated_at = '2026-07-19T01:00:00.000456Z',
          updated_at = '2026-07-19T01:00:00.000789Z'
        where package_record_id = $1
      `, [ids.dlcPackage]);
    });

    const v2 = await inTransaction((transaction) => moderation().softDeletePackage(
      moderator,
      transaction,
      deleteCommandV1(),
    ));
    const second = await inTransaction((transaction) => moderation().softDeletePackage(
      moderator,
      transaction,
      deleteCommand(
        ids.dlcPackage,
        'Official content maintenance',
        '2026-07-19T01:00:00.000Z',
        0,
      ),
    ));

    expect(v2.mutation.state).toMatchObject({
      availability: 'withdrawn',
      availabilityRevision: 1,
    });
    expect(second.mutation.state).toMatchObject({
      availability: 'withdrawn',
      availabilityRevision: 1,
    });

    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_packages
        set deleted_at = '2026-07-19T02:00:00.000456Z',
          availability_updated_at = '2026-07-19T02:00:00.000456Z',
          updated_at = '2026-07-19T02:00:00.000789Z'
        where package_record_id = $1
      `, [ids.dlcPackage]);
    });
    const restored = await inTransaction((transaction) => (
      moderation().restorePackage(moderator, transaction, {
        schemaVersion: 1,
        data: {
          mutationId: nextMutationId(),
          packageRecordId: ids.dlcPackage,
          expectedAvailability: 'withdrawn',
          expectedAvailabilityRevision: 1,
          expectedAvailabilityUpdatedAt: '2026-07-19T02:00:00.000Z',
          reason: 'Official content restored',
        },
      })
    ));
    expect(restored.mutation.state).toMatchObject({
      availability: 'available',
      availabilityRevision: 2,
      deletedAt: null,
    });
  });

  it('rolls back a claimed current audit when the package update cannot complete', async () => {
    await database.exec(`
      create function workshop_test_skip_moderation_update() returns trigger
      language plpgsql as $$
      begin
        if new.package_record_id = '${ids.publishedPackage}'::uuid
          and new.availability_revision <> old.availability_revision then
          return null;
        end if;
        return new;
      end;
      $$;
      create trigger workshop_test_skip_moderation_update
      before update on workshop_packages
      for each row execute function workshop_test_skip_moderation_update();
    `);

    await expect(inTransaction((transaction) => moderation().softDeletePackage(
      moderator,
      transaction,
      deleteCommandV1(),
    ))).rejects.toMatchObject({ code: 'MODERATION_DATA_INTEGRITY_FAILED' });
    expect(await readPackageAvailability()).toMatchObject({
      deleted_at: null,
      availability_revision: 0,
    });
    expect(await readAudits()).toHaveLength(0);
  });

  it('rolls back the package transition and audit when Registry request preparation fails', async () => {
    registryPrepareFailure = new Error('Registry request preparation failed');

    await expect(inTransaction((transaction) => moderation().softDeletePackage(
      moderator,
      transaction,
      deleteCommandV1(),
    ))).rejects.toThrow('Registry request preparation failed');

    expect(registryReservationCalls).toEqual([ids.publishedPackage]);
    expect(registryPrepareCalls).toEqual([ids.publishedPackage]);
    expect(await readPackageAvailability()).toMatchObject({
      deleted_at: null,
      deleted_by_profile_id: null,
      availability_revision: 0,
      availability_updated_at: new Date('2026-07-19T00:00:00.000Z'),
    });
    expect(await readAudits()).toHaveLength(0);
  });

  it('preserves persisted package state schema failures without writing an audit', async () => {
    await withReplicaFixtureWrites(database, () => database.query(`
      update workshop_packages set availability_updated_at = '10000-01-01T00:00:00Z',
        updated_at = '10000-01-01T00:00:00Z'
      where package_record_id = $1
    `, [ids.publishedPackage]));
    await expect(inTransaction((transaction) => moderation().softDeletePackage(
      moderator, transaction, deleteCommand(),
    ))).rejects.toMatchObject({
      code: 'MODERATION_DATA_INTEGRITY_FAILED',
      cause: { name: 'ZodError', issues: expect.any(Array), packageRecordId: ids.publishedPackage },
    });
    expect((await readPackage()).deleted_at).toBeNull();
    expect(await readAudits()).toHaveLength(0);
  });

  it('fails closed when an availability revision has no safe successor', async () => {
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_packages
        set deleted_at = '2026-07-19T01:00:00Z',
          deleted_by_profile_id = $2,
          availability_revision = $3,
          availability_updated_at = '2026-07-19T01:00:00Z',
          updated_at = '2026-07-19T01:00:00Z'
        where package_record_id = $1
      `, [ids.publishedPackage, ids.moderator, Number.MAX_SAFE_INTEGER]);
    });

    await expect(inTransaction((transaction) => moderation().restorePackage(
      moderator,
      transaction,
      restoreCommandV1({
        expectedAvailabilityRevision: Number.MAX_SAFE_INTEGER,
        expectedAvailabilityUpdatedAt: '2026-07-19T01:00:00.000Z',
      }),
    ))).rejects.toMatchObject({ code: 'MODERATION_DATA_INTEGRITY_FAILED' });
    expect(await readAudits()).toHaveLength(0);
  });

  it('uses the exact availability timestamp as a restore CAS token', async () => {
    const service = moderation();
    await inTransaction((transaction) => service.softDeletePackage(
      moderator,
      transaction,
      deleteCommand(),
    ));
    await expect(inTransaction((transaction) => service.restorePackage(
      moderator,
      transaction,
      restoreCommand('2026-07-19T00:59:59.000Z'),
    ))).rejects.toMatchObject({ code: 'PACKAGE_STATE_CONFLICT' });
    expect((await readPackage()).deleted_by_profile_id).toBe(ids.moderator);
    expect(await readAudits()).toHaveLength(1);
  });

  it('rejects a stale restore token after a delete-restore-delete ABA sequence', async () => {
    observedTimes = Array.from(
      { length: 3 },
      () => new Date('2026-07-19T01:00:00.000Z'),
    );
    const service = moderation();
    const firstDelete = await inTransaction((transaction) => service.softDeletePackage(
      moderator,
      transaction,
      deleteCommand(),
    ));
    const restored = await inTransaction((transaction) => service.restorePackage(
      moderator,
      transaction,
      restoreCommand(firstDelete.mutation.state.deletedAt!),
    ));
    const secondDelete = await inTransaction((transaction) => service.softDeletePackage(
      moderator,
      transaction,
      deleteCommand(
        ids.publishedPackage,
        'Policy violation',
        restored.mutation.state.availabilityUpdatedAt,
        restored.mutation.state.availabilityRevision,
      ),
    ));

    expect(Date.parse(secondDelete.mutation.state.deletedAt!)).toBeGreaterThan(
      Date.parse(firstDelete.mutation.state.deletedAt!),
    );
    await expect(inTransaction((transaction) => service.restorePackage(
      moderator,
      transaction,
      restoreCommand(firstDelete.mutation.state.deletedAt!),
    ))).rejects.toMatchObject({ code: 'PACKAGE_STATE_CONFLICT' });
    expect((await readPackage()).deleted_at?.toISOString()).toBe(
      secondDelete.mutation.state.deletedAt,
    );
    expect(await readAudits()).toHaveLength(3);
  });

  it('rejects a stale active token after a delete-restore ABA sequence', async () => {
    const service = moderation();
    const staleDelete = deleteCommand();
    const deleted = await inTransaction((transaction) => service.softDeletePackage(
      moderator,
      transaction,
      deleteCommand(),
    ));
    await inTransaction((transaction) => service.restorePackage(
      moderator,
      transaction,
      restoreCommand(deleted.mutation.state.availabilityUpdatedAt),
    ));

    await expect(inTransaction((transaction) => service.softDeletePackage(
      moderator,
      transaction,
      staleDelete,
    ))).rejects.toMatchObject({ code: 'PACKAGE_STATE_CONFLICT' });
    expect((await readPackage()).deleted_at).toBeNull();
    expect(await readAudits()).toHaveLength(2);
  });

  it('serializes concurrent deletes into one change and one CAS conflict', async () => {
    const service = moderation();
    const outcomes = await Promise.allSettled([
      inTransaction((transaction) => service.softDeletePackage(
        moderator,
        transaction,
        deleteCommand(ids.publishedPackage, 'First report'),
      )),
      inTransaction((transaction) => service.softDeletePackage(
        moderator,
        transaction,
        deleteCommand(ids.publishedPackage, 'Second report'),
      )),
    ]);
    expect(outcomes.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    const rejected = outcomes.find(({ status }) => status === 'rejected');
    expect(rejected).toMatchObject({
      status: 'rejected',
      reason: { code: 'PACKAGE_STATE_CONFLICT' },
    });
    expect(await readAudits()).toHaveLength(1);
  });

  it.each([
    ['pending request', 'pending'],
    ['running request with a ready snapshot', 'running_ready'],
  ] as const)(
    'blocks package withdrawal while its release publication has a durable %s reservation',
    async (_label, reservationState) => {
      await seedRegistryReleaseReservation(reservationState);

      await expect(inTransaction((transaction) => moderation().softDeletePackage(
        moderator,
        transaction,
        deleteCommand(),
      ))).rejects.toMatchObject({ code: 'PACKAGE_STATE_CONFLICT' });

      expect(await readPackage()).toEqual({
        deleted_at: null,
        deleted_by_profile_id: null,
      });
      expect(await readAudits()).toHaveLength(0);
    },
  );

  it('preserves invalid reservation cause and identity without withdrawing the package', async () => {
    await seedRegistryReleaseReservation('pending');
    if (registryReleaseSourceEnvelope.data.kind !== 'release_published') {
      throw new Error('Expected a release publication fixture');
    }
    const invalidSource = {
      ...registryReleaseSourceEnvelope,
      data: {
        ...registryReleaseSourceEnvelope.data,
        release: { ...registryReleaseSourceEnvelope.data.release, version: 'invalid' },
      },
    };
    await withReplicaFixtureWrites(database, () => database.query(`
      update workshop_registry_publication_requests
      set source_envelope = $2::jsonb, source_hash = $3
      where request_id = $1
    `, [
      ids.registryPendingRequest,
      JSON.stringify(invalidSource),
      createHash('sha256').update(requireCanonicalJson(invalidSource)).digest('hex'),
    ]));

    await expect(inTransaction((transaction) => moderation().softDeletePackage(
      moderator,
      transaction,
      deleteCommand(),
    ))).rejects.toMatchObject({
      code: 'MODERATION_DATA_INTEGRITY_FAILED',
      cause: {
        requestId: ids.registryPendingRequest,
        requestStatus: 'pending',
        snapshotStatus: null,
        cause: { code: 'data_integrity', cause: { name: 'ZodError', issues: expect.any(Array) } },
      },
    });
    expect((await readPackage()).deleted_at).toBeNull();
    expect(await readAudits()).toHaveLength(0);
  });

  it('keeps blocking a retry after external pointer CAS response loss', async () => {
    await seedRegistryReleaseReservation('running_ready');
    const service = moderation();

    for (let attempt = 0; attempt < 2; attempt += 1) {
      await expect(inTransaction((transaction) => service.softDeletePackage(
        moderator,
        transaction,
        deleteCommand(),
      ))).rejects.toMatchObject({ code: 'PACKAGE_STATE_CONFLICT' });
    }

    await expect(database.query<{
      request_status: string;
      snapshot_status: string;
    }>(`
      select request.status as request_status, snapshot.status as snapshot_status
      from workshop_registry_publication_requests request
      join workshop_registry_snapshots snapshot using (request_id)
      where request.request_id = $1
    `, [ids.registryRunningRequest], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [{ request_status: 'running', snapshot_status: 'ready' }],
    });
    expect((await readPackage()).deleted_at).toBeNull();
    expect(await readAudits()).toHaveLength(0);
  });

  it('releases a failed request with a failed snapshot for package withdrawal', async () => {
    await seedRegistryReleaseReservation('failed_failed');

    const deleted = await inTransaction((transaction) => moderation().softDeletePackage(
      moderator,
      transaction,
      deleteCommand(),
    ));

    expect(deleted.mutation).toMatchObject({
      changed: true,
      state: {
        packageRecordId: ids.publishedPackage,
        deletedAt: '2026-07-19T01:00:00.000Z',
      },
    });
    expect(await readAudits()).toHaveLength(1);
  });

  it('rejects an occupied current mutation identity before transitioning', async () => {
    const command = deleteCommand();
    const existingDetails = workshopModerationAuditCodec.encode({
      sourceAuditSchemaVersion: 1,
      eventId: command.data.mutationId,
      action: 'soft_delete',
      commandLineage: {
        sourceCommandSchemaVersion: 1,
        mutationId: command.data.mutationId,
        expectedAvailability: command.data.expectedAvailability,
        expectedAvailabilityRevision: command.data.expectedAvailabilityRevision,
        expectedAvailabilityUpdatedAt: command.data.expectedAvailabilityUpdatedAt,
      },
      actor: { profileId: ids.moderator },
      target: { packageRecordId: ids.publishedPackage, packageId },
      before: {
        availability: 'available',
        availabilityRevision: 0,
        availabilityUpdatedAt: '2026-07-19T00:00:00.000Z',
        deletedAt: null,
        deletedByProfileId: null,
        updatedAt: '2026-07-19T00:00:00.000Z',
      },
      after: {
        availability: 'withdrawn',
        availabilityRevision: 1,
        availabilityUpdatedAt: '2026-07-19T00:00:00.001Z',
        deletedAt: '2026-07-19T00:00:00.001Z',
        deletedByProfileId: ids.moderator,
        updatedAt: '2026-07-19T00:00:00.001Z',
      },
      reason: command.data.reason,
    });
    await database.query(`
      insert into workshop_package_audit_events (
        event_id, package_record_id, event_type, actor_profile_id,
        details_envelope, occurred_at
      ) values ($1, $2, 'seed_collision', $3, $4::jsonb, '2026-07-19T00:00:00Z')
    `, [
      command.data.mutationId,
      ids.publishedPackage,
      ids.moderator,
      JSON.stringify(existingDetails),
    ]);

    await expect(inTransaction((transaction) => moderation().softDeletePackage(
      moderator,
      transaction,
      command,
    ))).rejects.toMatchObject({ code: 'MUTATION_ID_CONFLICT' });
    expect(await readPackage()).toEqual({
      deleted_at: null,
      deleted_by_profile_id: null,
    });
    expect(await readAudits()).toHaveLength(1);
  });

  it('hides unpublished, missing, and unauthorized packages without auditing', async () => {
    const service = moderation();
    const attempts = [
      () => inTransaction((transaction) => service.softDeletePackage(
        moderator,
        transaction,
        deleteCommand(ids.unpublishedPackage),
      )),
      () => inTransaction((transaction) => service.softDeletePackage(
        moderator,
        transaction,
        deleteCommand(ids.markerOnlyPackage),
      )),
      () => inTransaction((transaction) => service.softDeletePackage(
        moderator,
        transaction,
        deleteCommand('019b1022-8a8e-7a86-96e8-3d458ac39999'),
      )),
      () => inTransaction((transaction) => service.softDeletePackage(
        ordinaryPublisher,
        transaction,
        deleteCommand(),
      )),
      () => inTransaction((transaction) => service.softDeletePackage(
        bannedModerator,
        transaction,
        deleteCommand(),
      )),
    ];
    for (const attempt of attempts) {
      await expect(attempt()).rejects.toMatchObject({ code: 'PACKAGE_NOT_FOUND' });
    }
    expect(await readAudits()).toHaveLength(0);
    expect((await readPackage()).deleted_at).toBeNull();
  });
});
