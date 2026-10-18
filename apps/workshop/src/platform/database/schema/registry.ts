import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgSequence,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import {
  workshopBlobEnvironment,
  workshopRegistryObjectKind,
  workshopRegistryObjectStatus,
  workshopRegistryRequestKind,
  workshopRegistryRequestStatus,
  workshopRegistrySnapshotStatus,
} from './enums';
import { workshopPackages } from './packages';
import {
  workshopPackageReleases,
  workshopReleasePublications,
} from './publication';
import {
  jsSafeNonnegativeIntegerCheck,
  jsSafePositiveIntegerCheck,
  sha256Check,
  uuidV7Check,
  versionedObjectEnvelopeCheck,
} from './shared';

const registryPublicStoreCheck = (environment: unknown, storeIdentity: unknown) => sql`(
  (${environment} = 'production' and ${storeIdentity} = 'workshop-blob-public')
  or (${environment} = 'preview' and ${storeIdentity} = 'workshop-preview-blob-public')
)`;

/**
 * Registry generations are global inside one environment database and may exceed
 * JavaScript's safe integer range. Domain/wire adapters must encode them as
 * positive decimal strings instead of coercing them to numbers.
 */
export const workshopRegistryGenerationSequence = pgSequence(
  'workshop_registry_generation_seq',
  {
    startWith: '1',
    minValue: '1',
    increment: '1',
    cycle: false,
  },
);

/**
 * Durable FIFO order allocated only after a producer owns the Registry writer
 * lock. Transaction timestamps cannot provide this ordering because `now()` is
 * fixed when a PostgreSQL transaction starts, before it may wait on that lock.
 */
export const workshopRegistryQueueOrdinalSequence = pgSequence(
  'workshop_registry_queue_ordinal_seq',
  {
    startWith: '1',
    minValue: '1',
    increment: '1',
    cycle: false,
  },
);

/**
 * Published history is immutable. Database delete guards admit only a package-
 * locked, pre-publication `release_published` cleanup after its snapshot and
 * ReleaseDocument rows have already been removed in strict FK order.
 */
export const workshopRegistryPublicationRequests = pgTable(
  'workshop_registry_publication_requests',
  {
    requestId: uuid('request_id').primaryKey(),
    environment: workshopBlobEnvironment('environment').notNull(),
    trustDomain: text('trust_domain').notNull(),
    kind: workshopRegistryRequestKind('kind').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    packageRecordId: uuid('package_record_id').references(
      () => workshopPackages.packageRecordId,
      { onDelete: 'restrict' },
    ),
    releaseId: uuid('release_id'),
    releasePublicationId: uuid('release_publication_id'),
    plannedReleaseId: uuid('planned_release_id'),
    sourceAvailabilityRevision: bigint('source_availability_revision', {
      mode: 'number',
    }),
    sourceChangedAt: timestamp('source_changed_at', {
      withTimezone: true,
      mode: 'date',
    }),
    sourceEnvelope: jsonb('source_envelope').notNull().$type<unknown>(),
    sourceHash: text('source_hash').notNull(),
    queueOrdinal: bigint('queue_ordinal', { mode: 'bigint' })
      .notNull()
      .default(sql`nextval('workshop_registry_queue_ordinal_seq')`),
    status: workshopRegistryRequestStatus('status').notNull().default('pending'),
    allocatedGeneration: bigint('allocated_generation', { mode: 'bigint' }),
    attemptCount: integer('attempt_count').notNull().default(0),
    claimToken: uuid('claim_token'),
    claimedBy: text('claimed_by'),
    leaseExpiresAt: timestamp('lease_expires_at', {
      withTimezone: true,
      mode: 'date',
    }),
    failureEnvelope: jsonb('failure_envelope').$type<unknown>(),
    failureHash: text('failure_hash'),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check('workshop_registry_requests_id_v7', uuidV7Check(table.requestId)),
    check(
      'workshop_registry_requests_environment',
      sql`${table.trustDomain} = ${table.environment}::text`,
    ),
    check(
      'workshop_registry_requests_idempotency_key',
      sql`char_length(${table.idempotencyKey}) between 1 and 255
        and btrim(${table.idempotencyKey}) = ${table.idempotencyKey}`,
    ),
    check(
      'workshop_registry_requests_source',
      sql`${versionedObjectEnvelopeCheck(table.sourceEnvelope)}
        and ${table.sourceEnvelope} ->> 'schemaVersion' in ('1', '2', '3')
        and ${sha256Check(table.sourceHash)}`,
    ),
    check(
      'workshop_registry_requests_source_revision',
      jsSafeNonnegativeIntegerCheck(table.sourceAvailabilityRevision),
    ),
    check(
      'workshop_registry_requests_source_shape',
      sql`(case ${table.kind}
        when 'release_published' then
          ${table.packageRecordId} is not null
          and ${table.releaseId} is null
          and ${table.releasePublicationId} is not null
          and ${table.plannedReleaseId} is not null
          and ${table.sourceAvailabilityRevision} = 0
          and ${table.sourceChangedAt} is not null
          and ${table.sourceEnvelope} #>> '{data,kind}' = 'release_published'
          and ${table.sourceEnvelope} #>> '{data,releasePublicationId}'
            = ${table.releasePublicationId}::text
          and ${table.sourceEnvelope} #>> '{data,plannedReleaseId}'
            = ${table.plannedReleaseId}::text
          and ${table.sourceEnvelope} #>> '{data,package,packageRecordId}'
            = ${table.packageRecordId}::text
          and jsonb_typeof(${table.sourceEnvelope} #> '{data,package,packageId}')
            = 'string'
          and jsonb_typeof(${table.sourceEnvelope} #> '{data,release,version}')
            = 'string'
          and ${table.sourceEnvelope} #>> '{data,release,availability}' = 'available'
          and jsonb_typeof(
            ${table.sourceEnvelope} #> '{data,release,artifact,sha256}'
          ) = 'string'
          and (
            ${table.sourceEnvelope} ->> 'schemaVersion' = '1'
            or (
              ${table.sourceEnvelope} #>> '{data,targetPackage,availability}' = 'available'
              and ${table.sourceEnvelope} #>> '{data,targetPackage,packageId}'
                = ${table.sourceEnvelope} #>> '{data,package,packageId}'
              and ${table.sourceEnvelope} #>> '{data,publisherAuthority,type}'
                = ${table.sourceEnvelope} #>> '{data,package,type}'
            )
          )
        when 'package_withdrawn' then
          ${table.packageRecordId} is not null
          and ${table.releaseId} is null
          and ${table.releasePublicationId} is null
          and ${table.plannedReleaseId} is null
          and ${table.sourceChangedAt} is not null
          and ${table.sourceEnvelope} #>> '{data,kind}' = 'package_withdrawn'
          and ${table.sourceEnvelope} #>> '{data,packageRecordId}'
            = ${table.packageRecordId}::text
          and case
            when ${table.sourceEnvelope} ->> 'schemaVersion' = '1' then
              ${table.sourceAvailabilityRevision} is null
              and jsonb_typeof(${table.sourceEnvelope} #> '{data,packageId}') = 'string'
            when ${table.sourceEnvelope} ->> 'schemaVersion' in ('2', '3') then
              ${table.sourceAvailabilityRevision} is not null
              and ${table.sourceEnvelope} #>> '{data,availabilityRevision}'
                = ${table.sourceAvailabilityRevision}::text
              and ${table.sourceEnvelope} #>> '{data,package,availability}' = 'withdrawn'
            else false
          end
        when 'package_restored' then
          ${table.packageRecordId} is not null
          and ${table.releaseId} is null
          and ${table.releasePublicationId} is null
          and ${table.plannedReleaseId} is null
          and ${table.sourceChangedAt} is not null
          and ${table.sourceEnvelope} #>> '{data,kind}' = 'package_restored'
          and ${table.sourceEnvelope} #>> '{data,packageRecordId}'
            = ${table.packageRecordId}::text
          and ${table.sourceEnvelope} #>> '{data,package,availability}' = 'available'
          and case
            when ${table.sourceEnvelope} ->> 'schemaVersion' = '1' then
              ${table.sourceAvailabilityRevision} is null
            when ${table.sourceEnvelope} ->> 'schemaVersion' in ('2', '3') then
              ${table.sourceAvailabilityRevision} is not null
              and ${table.sourceEnvelope} #>> '{data,availabilityRevision}'
                = ${table.sourceAvailabilityRevision}::text
            else false
          end
        when 'release_yanked' then
          ${table.packageRecordId} is not null
          and ${table.releaseId} is not null
          and ${table.releasePublicationId} is null
          and ${table.plannedReleaseId} is null
          and ${table.sourceAvailabilityRevision} is not null
          and ${table.sourceChangedAt} is not null
          and ${table.sourceEnvelope} #>> '{data,kind}' = 'release_yanked'
          and ${table.sourceEnvelope} #>> '{data,releaseId}' = ${table.releaseId}::text
          and ${table.sourceEnvelope} #>> '{data,availabilityRevision}'
            = ${table.sourceAvailabilityRevision}::text
          and case
            when ${table.sourceEnvelope} ->> 'schemaVersion' = '1' then true
            when ${table.sourceEnvelope} ->> 'schemaVersion' in ('2', '3') then
              jsonb_typeof(
                ${table.sourceEnvelope} #> '{data,availabilityUpdatedAt}'
              ) = 'string'
              and (
                ${table.sourceEnvelope} #>> '{data,availabilityUpdatedAt}'
              )::timestamp with time zone = ${table.sourceChangedAt}
              and ${table.sourceAvailabilityRevision} % 2 = 1
            else false
          end
        when 'release_restored' then
          ${table.packageRecordId} is not null
          and ${table.releaseId} is not null
          and ${table.releasePublicationId} is null
          and ${table.plannedReleaseId} is null
          and ${table.sourceAvailabilityRevision} is not null
          and ${table.sourceChangedAt} is not null
          and ${table.sourceEnvelope} #>> '{data,kind}' = 'release_restored'
          and ${table.sourceEnvelope} #>> '{data,releaseId}' = ${table.releaseId}::text
          and ${table.sourceEnvelope} #>> '{data,availabilityRevision}'
            = ${table.sourceAvailabilityRevision}::text
          and case
            when ${table.sourceEnvelope} ->> 'schemaVersion' = '1' then true
            when ${table.sourceEnvelope} ->> 'schemaVersion' in ('2', '3') then
              jsonb_typeof(
                ${table.sourceEnvelope} #> '{data,availabilityUpdatedAt}'
              ) = 'string'
              and (
                ${table.sourceEnvelope} #>> '{data,availabilityUpdatedAt}'
              )::timestamp with time zone = ${table.sourceChangedAt}
              and ${table.sourceAvailabilityRevision} % 2 = 0
            else false
          end
        when 'publisher_profile_changed' then
          ${table.packageRecordId} is null
          and ${table.releaseId} is null
          and ${table.releasePublicationId} is null
          and ${table.plannedReleaseId} is null
          and ${table.sourceAvailabilityRevision} is null
          and ${table.sourceChangedAt} is not null
          and ${table.sourceEnvelope} #>> '{data,kind}'
            = 'publisher_profile_changed'
          and jsonb_typeof(
            ${table.sourceEnvelope} #> '{data,publisherId}'
          ) = 'string'
          and ${table.sourceEnvelope} #>> '{data,publisher,publisherId}'
            = ${table.sourceEnvelope} #>> '{data,publisherId}'
          and case
            when ${table.sourceEnvelope} ->> 'schemaVersion' = '1' then true
            when ${table.sourceEnvelope} ->> 'schemaVersion' in ('2', '3') then
              jsonb_typeof(
                ${table.sourceEnvelope} #> '{data,publicProjectionRevision}'
              ) = 'number'
              and ${table.sourceEnvelope} #>> '{data,publicProjectionRevision}'
                ~ '^(0|[1-9][0-9]*)$'
              and (
                ${table.sourceEnvelope} #>> '{data,publicProjectionRevision}'
              )::numeric between 0 and 9007199254740991
              and jsonb_typeof(
                ${table.sourceEnvelope} #> '{data,publicProjectionChangedAt}'
              ) = 'string'
              and (
                ${table.sourceEnvelope} #>> '{data,publicProjectionChangedAt}'
              )::timestamp with time zone = ${table.sourceChangedAt}
            else false
          end
        else
          ${table.packageRecordId} is null
          and ${table.releaseId} is null
          and ${table.releasePublicationId} is null
          and ${table.plannedReleaseId} is null
          and ${table.sourceAvailabilityRevision} is null
          and ${table.sourceChangedAt} is not null
      end) is true`,
    ),
    check(
      'workshop_registry_requests_generation',
      sql`${table.allocatedGeneration} is null or ${table.allocatedGeneration} > 0`,
    ),
    check(
      'workshop_registry_requests_queue_ordinal',
      sql`${table.queueOrdinal} > 0`,
    ),
    check(
      'workshop_registry_requests_attempt_count',
      sql`${table.attemptCount} >= 0`,
    ),
    check(
      'workshop_registry_requests_claim_shape',
      sql`(
        (${table.status} = 'running'
          and ${table.claimToken} is not null
          and ${table.claimedBy} is not null
          and ${table.leaseExpiresAt} is not null
          and ${table.completedAt} is null)
        or
        (${table.status} <> 'running'
          and ${table.claimToken} is null
          and ${table.claimedBy} is null
          and ${table.leaseExpiresAt} is null
          and ((${table.status} = 'pending' and ${table.completedAt} is null)
            or (${table.status} in ('failed', 'succeeded')
              and ${table.completedAt} is not null)))
      )`,
    ),
    check(
      'workshop_registry_requests_failure_shape',
      sql`(
        ${table.status} = 'failed'
        and ${table.failureEnvelope} is not null
        and ${versionedObjectEnvelopeCheck(table.failureEnvelope)}
        and ${table.failureHash} is not null
        and ${sha256Check(table.failureHash)}
      ) or (
        ${table.status} <> 'failed'
        and ${table.failureEnvelope} is null
        and ${table.failureHash} is null
      )`,
    ),
    check(
      'workshop_registry_requests_success_generation',
      sql`${table.status} <> 'succeeded'
        or ${table.allocatedGeneration} is not null`,
    ),
    check(
      'workshop_registry_requests_updated_after_created',
      sql`${table.updatedAt} >= ${table.createdAt}`,
    ),
    unique('workshop_registry_requests_environment_idempotency_unique')
      .on(table.environment, table.idempotencyKey),
    unique('workshop_registry_requests_queue_ordinal_unique')
      .on(table.queueOrdinal),
    foreignKey({
      name: 'workshop_registry_requests_planned_release_fk',
      columns: [table.releasePublicationId, table.plannedReleaseId],
      foreignColumns: [
        workshopReleasePublications.releasePublicationId,
        workshopReleasePublications.plannedReleaseId,
      ],
    }).onDelete('restrict'),
    foreignKey({
      name: 'workshop_registry_requests_release_fk',
      columns: [table.packageRecordId, table.releaseId],
      foreignColumns: [
        workshopPackageReleases.packageRecordId,
        workshopPackageReleases.releaseId,
      ],
    }).onDelete('restrict'),
    uniqueIndex('workshop_registry_requests_running_unique')
      .on(table.trustDomain)
      .where(sql`${table.status} = 'running'`),
    index('workshop_registry_requests_claim_idx')
      .on(table.environment, table.status, table.queueOrdinal),
    index('workshop_registry_requests_package_idx')
      .on(table.packageRecordId, table.createdAt),
  ],
);

export const workshopRegistryObjects = pgTable(
  'workshop_registry_objects',
  {
    objectId: uuid('object_id').primaryKey(),
    environment: workshopBlobEnvironment('environment').notNull(),
    trustDomain: text('trust_domain').notNull(),
    storeIdentity: text('store_identity').notNull(),
    kind: workshopRegistryObjectKind('kind').notNull(),
    releasePublicationId: uuid('release_publication_id'),
    plannedReleaseId: uuid('planned_release_id'),
    pathname: text('pathname').notNull(),
    canonicalSha256: text('canonical_sha256').notNull(),
    canonicalByteLength: bigint('canonical_byte_length', { mode: 'number' }).notNull(),
    representationSha256: text('representation_sha256').notNull(),
    representationByteLength: bigint('representation_byte_length', {
      mode: 'number',
    }).notNull(),
    mediaType: text('media_type').notNull().default('application/json'),
    contentEncoding: text('content_encoding'),
    status: workshopRegistryObjectStatus('status').notNull().default('planned'),
    url: text('url'),
    etag: text('etag'),
    writtenAt: timestamp('written_at', { withTimezone: true, mode: 'date' }),
    verifiedAt: timestamp('verified_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check('workshop_registry_objects_id_v7', uuidV7Check(table.objectId)),
    check(
      'workshop_registry_objects_environment',
      sql`${table.trustDomain} = ${table.environment}::text
        and ${registryPublicStoreCheck(table.environment, table.storeIdentity)}`,
    ),
    check(
      'workshop_registry_objects_identity',
      sql`${sha256Check(table.canonicalSha256)}
        and ${sha256Check(table.representationSha256)}
        and ${jsSafePositiveIntegerCheck(table.canonicalByteLength)}
        and ${jsSafePositiveIntegerCheck(table.representationByteLength)}
        and ${table.mediaType} = 'application/json'
        and (${table.contentEncoding} is null or ${table.contentEncoding} = 'br')`,
    ),
    check(
      'workshop_registry_objects_kind_shape',
      sql`(
        ${table.kind} = 'index'
        and ${table.releasePublicationId} is null
        and ${table.plannedReleaseId} is null
        and ${table.pathname} = 'workshop-static/registry/v1/indexes/'
          || ${table.canonicalSha256} || '.json'
      ) or (
        ${table.kind} = 'release_document'
        and ${table.releasePublicationId} is not null
        and ${table.plannedReleaseId} is not null
        and ${table.pathname} ~ '^packages/[0-9a-f-]+/releases/[^/]+/release-document\\.json$'
      )`,
    ),
    check(
      'workshop_registry_objects_state_shape',
      sql`(
        ${table.status} = 'planned'
        and ${table.url} is null
        and ${table.etag} is null
        and ${table.writtenAt} is null
        and ${table.verifiedAt} is null
      ) or (
        ${table.status} = 'written'
        and ${table.url} is not null
        and ${table.etag} is not null
        and ${table.writtenAt} is not null
        and ${table.verifiedAt} is null
      ) or (
        ${table.status} = 'verified'
        and ${table.url} is not null
        and ${table.etag} is not null
        and ${table.writtenAt} is not null
        and ${table.verifiedAt} is not null
        and ${table.verifiedAt} >= ${table.writtenAt}
      )`,
    ),
    check(
      'workshop_registry_objects_updated_after_created',
      sql`${table.updatedAt} >= ${table.createdAt}`,
    ),
    unique('workshop_registry_objects_store_path_unique')
      .on(table.environment, table.storeIdentity, table.pathname),
    unique('workshop_registry_objects_content_identity_unique')
      .on(table.environment, table.kind, table.canonicalSha256),
    unique('workshop_registry_objects_snapshot_identity_unique').on(
      table.objectId,
      table.environment,
      table.pathname,
      table.canonicalSha256,
      table.canonicalByteLength,
    ),
    unique('workshop_registry_objects_release_identity_unique')
      .on(table.objectId, table.plannedReleaseId),
    foreignKey({
      name: 'workshop_registry_objects_planned_release_fk',
      columns: [table.releasePublicationId, table.plannedReleaseId],
      foreignColumns: [
        workshopReleasePublications.releasePublicationId,
        workshopReleasePublications.plannedReleaseId,
      ],
    }).onDelete('restrict'),
    uniqueIndex('workshop_registry_objects_release_unique')
      .on(table.environment, table.plannedReleaseId)
      .where(sql`${table.kind} = 'release_document'`),
    index('workshop_registry_objects_pending_idx')
      .on(table.environment, table.status, table.createdAt),
  ],
);

export const workshopRegistrySnapshots = pgTable(
  'workshop_registry_snapshots',
  {
    snapshotId: uuid('snapshot_id').primaryKey(),
    requestId: uuid('request_id').notNull().references(
      () => workshopRegistryPublicationRequests.requestId,
      { onDelete: 'restrict' },
    ),
    previousSnapshotId: uuid('previous_snapshot_id'),
    environment: workshopBlobEnvironment('environment').notNull(),
    trustDomain: text('trust_domain').notNull(),
    generation: bigint('generation', { mode: 'bigint' }).notNull(),
    sourceHash: text('source_hash').notNull(),
    indexObjectId: uuid('index_object_id').notNull(),
    indexPathname: text('index_pathname').notNull(),
    indexSha256: text('index_sha256').notNull(),
    indexByteLength: bigint('index_byte_length', { mode: 'number' }).notNull(),
    status: workshopRegistrySnapshotStatus('status').notNull().default('building'),
    descriptorEnvelope: jsonb('descriptor_envelope').$type<unknown>(),
    descriptorHash: text('descriptor_hash'),
    signatureAlgorithm: text('signature_algorithm'),
    signingKeyId: text('signing_key_id'),
    descriptorCreatedAt: timestamp('descriptor_created_at', {
      withTimezone: true,
      mode: 'date',
    }),
    descriptorExpiresAt: timestamp('descriptor_expires_at', {
      withTimezone: true,
      mode: 'date',
    }),
    expectedCurrentEtag: text('expected_current_etag'),
    expectedHeadRevision: bigint('expected_head_revision', { mode: 'number' }),
    currentEtag: text('current_etag'),
    objectsVerifiedAt: timestamp('objects_verified_at', {
      withTimezone: true,
      mode: 'date',
    }),
    pointerSwitchedAt: timestamp('pointer_switched_at', {
      withTimezone: true,
      mode: 'date',
    }),
    publishedAt: timestamp('published_at', { withTimezone: true, mode: 'date' }),
    supersededAt: timestamp('superseded_at', { withTimezone: true, mode: 'date' }),
    failedAt: timestamp('failed_at', { withTimezone: true, mode: 'date' }),
    failureEnvelope: jsonb('failure_envelope').$type<unknown>(),
    failureHash: text('failure_hash'),
    recordedAt: timestamp('recorded_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check('workshop_registry_snapshots_id_v7', uuidV7Check(table.snapshotId)),
    check(
      'workshop_registry_snapshots_environment',
      sql`${table.trustDomain} = ${table.environment}::text`,
    ),
    check('workshop_registry_snapshots_generation', sql`${table.generation} > 0`),
    check(
      'workshop_registry_snapshots_expected_head_shape',
      sql`(${table.previousSnapshotId} is null) = (${table.expectedCurrentEtag} is null)
        and (${table.previousSnapshotId} is null) = (${table.expectedHeadRevision} is null)
        and (${table.expectedCurrentEtag} is null
          or char_length(${table.expectedCurrentEtag}) between 1 and 512)
        and (${table.expectedHeadRevision} is null
          or ${jsSafeNonnegativeIntegerCheck(table.expectedHeadRevision)})`,
    ),
    check(
      'workshop_registry_snapshots_hashes',
      sql`${sha256Check(table.sourceHash)}
        and ${sha256Check(table.indexSha256)}
        and ${jsSafePositiveIntegerCheck(table.indexByteLength)}`,
    ),
    check(
      'workshop_registry_snapshots_descriptor_shape',
      sql`(
        ${table.descriptorEnvelope} is null
        and ${table.descriptorHash} is null
        and ${table.signatureAlgorithm} is null
        and ${table.signingKeyId} is null
        and ${table.descriptorCreatedAt} is null
        and ${table.descriptorExpiresAt} is null
      ) or (
        jsonb_typeof(${table.descriptorEnvelope}) = 'object'
        and ${table.descriptorEnvelope} ->> 'schemaVersion' = '1'
        and ${table.descriptorHash} is not null
        and ${sha256Check(table.descriptorHash)}
        and ${table.signatureAlgorithm} = 'Ed25519'
        and ${table.signingKeyId} ~ '^[a-z0-9][a-z0-9._-]{0,63}$'
        and ${table.descriptorEnvelope} #>> '{signature,value}'
          ~ '^[A-Za-z0-9_-]{85}[AQgw]$'
        and ${table.descriptorCreatedAt} is not null
        and ${table.descriptorExpiresAt}
          = ${table.descriptorCreatedAt} + interval '7 days'
      )`,
    ),
    check(
      'workshop_registry_snapshots_status_shape',
      sql`case ${table.status}
        when 'building' then
          ${table.descriptorEnvelope} is null
          and ${table.objectsVerifiedAt} is null
          and ${table.currentEtag} is null
          and ${table.pointerSwitchedAt} is null
          and ${table.publishedAt} is null
          and ${table.supersededAt} is null
          and ${table.failedAt} is null
        when 'ready' then
          ${table.descriptorEnvelope} is not null
          and ${table.objectsVerifiedAt} is not null
          and ${table.currentEtag} is null
          and ${table.pointerSwitchedAt} is null
          and ${table.publishedAt} is null
          and ${table.supersededAt} is null
          and ${table.failedAt} is null
        when 'current' then
          ${table.descriptorEnvelope} is not null
          and ${table.objectsVerifiedAt} is not null
          and ${table.currentEtag} is not null
          and ${table.pointerSwitchedAt} is not null
          and ${table.publishedAt} is not null
          and ${table.supersededAt} is null
          and ${table.failedAt} is null
        when 'superseded' then
          ${table.descriptorEnvelope} is not null
          and ${table.objectsVerifiedAt} is not null
          and ${table.currentEtag} is not null
          and ${table.pointerSwitchedAt} is not null
          and ${table.publishedAt} is not null
          and ${table.supersededAt} is not null
          and ${table.failedAt} is null
        else
          ${table.failedAt} is not null
          and ${table.currentEtag} is null
          and ${table.pointerSwitchedAt} is null
          and ${table.publishedAt} is null
          and ${table.supersededAt} is null
      end`,
    ),
    check(
      'workshop_registry_snapshots_failure_shape',
      sql`(
        ${table.status} = 'failed'
        and ${table.failureEnvelope} is not null
        and ${versionedObjectEnvelopeCheck(table.failureEnvelope)}
        and ${table.failureHash} is not null
        and ${sha256Check(table.failureHash)}
      ) or (
        ${table.status} <> 'failed'
        and ${table.failureEnvelope} is null
        and ${table.failureHash} is null
      )`,
    ),
    check(
      'workshop_registry_snapshots_updated_after_recorded',
      sql`${table.updatedAt} >= ${table.recordedAt}`,
    ),
    foreignKey({
      name: 'workshop_registry_snapshots_previous_fk',
      columns: [table.previousSnapshotId],
      foreignColumns: [table.snapshotId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'workshop_registry_snapshots_index_object_fk',
      columns: [
        table.indexObjectId,
        table.environment,
        table.indexPathname,
        table.indexSha256,
        table.indexByteLength,
      ],
      foreignColumns: [
        workshopRegistryObjects.objectId,
        workshopRegistryObjects.environment,
        workshopRegistryObjects.pathname,
        workshopRegistryObjects.canonicalSha256,
        workshopRegistryObjects.canonicalByteLength,
      ],
    }).onDelete('restrict'),
    unique('workshop_registry_snapshots_request_unique').on(table.requestId),
    unique('workshop_registry_snapshots_generation_unique')
      .on(table.trustDomain, table.generation),
    unique('workshop_registry_snapshots_id_generation_unique')
      .on(table.snapshotId, table.generation),
    unique('workshop_registry_snapshots_head_identity_unique').on(
      table.snapshotId,
      table.trustDomain,
      table.environment,
      table.generation,
      table.indexPathname,
      table.indexSha256,
      table.descriptorHash,
      table.currentEtag,
    ),
    uniqueIndex('workshop_registry_snapshots_current_unique')
      .on(table.trustDomain)
      .where(sql`${table.status} = 'current'`),
    index('workshop_registry_snapshots_status_idx')
      .on(table.environment, table.status, table.generation),
  ],
);

export const workshopRegistryHeads = pgTable(
  'workshop_registry_heads',
  {
    trustDomain: text('trust_domain').primaryKey(),
    environment: workshopBlobEnvironment('environment').notNull(),
    snapshotId: uuid('snapshot_id').notNull(),
    generation: bigint('generation', { mode: 'bigint' }).notNull(),
    indexPathname: text('index_pathname').notNull(),
    indexSha256: text('index_sha256').notNull(),
    descriptorHash: text('descriptor_hash').notNull(),
    currentEtag: text('current_etag').notNull(),
    revision: bigint('revision', { mode: 'number' }).notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'workshop_registry_heads_environment',
      sql`${table.trustDomain} = ${table.environment}::text`,
    ),
    check('workshop_registry_heads_generation', sql`${table.generation} > 0`),
    check(
      'workshop_registry_heads_hashes',
      sql`${sha256Check(table.indexSha256)} and ${sha256Check(table.descriptorHash)}`,
    ),
    check(
      'workshop_registry_heads_revision',
      jsSafeNonnegativeIntegerCheck(table.revision),
    ),
    foreignKey({
      name: 'workshop_registry_heads_snapshot_fk',
      columns: [
        table.snapshotId,
        table.trustDomain,
        table.environment,
        table.generation,
        table.indexPathname,
        table.indexSha256,
        table.descriptorHash,
        table.currentEtag,
      ],
      foreignColumns: [
        workshopRegistrySnapshots.snapshotId,
        workshopRegistrySnapshots.trustDomain,
        workshopRegistrySnapshots.environment,
        workshopRegistrySnapshots.generation,
        workshopRegistrySnapshots.indexPathname,
        workshopRegistrySnapshots.indexSha256,
        workshopRegistrySnapshots.descriptorHash,
        workshopRegistrySnapshots.currentEtag,
      ],
    }).onDelete('restrict'),
    unique('workshop_registry_heads_environment_unique').on(table.environment),
    unique('workshop_registry_heads_snapshot_unique').on(table.snapshotId),
  ],
);

export const workshopPackageReleaseRegistryStates = pgTable(
  'workshop_package_release_registry_states',
  {
    releaseId: uuid('release_id').primaryKey(),
    packageRecordId: uuid('package_record_id').notNull(),
    releaseDocumentObjectId: uuid('release_document_object_id').notNull(),
    firstVisibleSnapshotId: uuid('first_visible_snapshot_id'),
    firstVisibleGeneration: bigint('first_visible_generation', { mode: 'bigint' }),
    firstVisibleAt: timestamp('first_visible_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'workshop_package_release_registry_states_visible_shape',
      sql`(
        ${table.firstVisibleSnapshotId} is null
        and ${table.firstVisibleGeneration} is null
        and ${table.firstVisibleAt} is null
      ) or (
        ${table.firstVisibleSnapshotId} is not null
        and ${table.firstVisibleGeneration} > 0
        and ${table.firstVisibleAt} is not null
      )`,
    ),
    check(
      'workshop_package_release_registry_states_updated',
      sql`${table.updatedAt} >= ${table.createdAt}`,
    ),
    foreignKey({
      name: 'workshop_package_release_registry_states_release_fk',
      columns: [table.packageRecordId, table.releaseId],
      foreignColumns: [
        workshopPackageReleases.packageRecordId,
        workshopPackageReleases.releaseId,
      ],
    }).onDelete('restrict'),
    foreignKey({
      name: 'workshop_package_release_registry_states_document_fk',
      columns: [table.releaseDocumentObjectId, table.releaseId],
      foreignColumns: [
        workshopRegistryObjects.objectId,
        workshopRegistryObjects.plannedReleaseId,
      ],
    }).onDelete('restrict'),
    foreignKey({
      name: 'workshop_package_release_registry_states_snapshot_fk',
      columns: [table.firstVisibleSnapshotId, table.firstVisibleGeneration],
      foreignColumns: [
        workshopRegistrySnapshots.snapshotId,
        workshopRegistrySnapshots.generation,
      ],
    }).onDelete('restrict'),
    unique('workshop_package_release_registry_states_document_unique')
      .on(table.releaseDocumentObjectId),
  ],
);
