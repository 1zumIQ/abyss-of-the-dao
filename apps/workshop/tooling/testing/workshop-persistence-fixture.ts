import type { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach } from 'vitest';

import type {
  WorkshopDatabaseExecutor,
  WorkshopDatabaseTransaction,
} from '@daoyuan/database/workshop/contract';
import { workshopPackageReleases } from '@daoyuan/database/workshop/schema';
import {
  seedWorkshopAuthoringDraft,
  seedWorkshopPackage,
  seedWorkshopProfileUsage,
  seedWorkshopPublisherProfile,
  seedWorkshopRoleGrant,
  seedWorkshopUnpublishedQuotaAllocation,
  seedWorkshopVersionWorkflow,
  type WorkshopFixtureTarget,
} from '@daoyuan/database/testing/workshop/fixtures';
import { createWorkshopPGliteTestDatabase } from '@daoyuan/database/testing/workshop/pglite';
import { shareWorkshopPGliteDatabaseAcrossFile } from '@daoyuan/database/testing/workshop/file-database';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { authoringDraftCodec, type AuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import { WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS } from '@daoyuan/domain/assets';
import { WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES } from '@daoyuan/domain/normalized-image';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';

/**
 * Shared harness and seeders for Workshop App persistence integration tests.
 * Single rows come from `@daoyuan/database/testing/workshop/fixtures`; this
 * module composes them into the accounts, Drafts, releases and private images
 * the App's tests start from.
 */

type RunInTransaction = <Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
) => Promise<Result>;

type WorkshopPersistenceHarness = Readonly<{
  /** The current test's PGlite engine. */
  readonly database: PGlite;
  execute: WorkshopDatabaseExecutor;
  inTransaction: RunInTransaction;
}>;

/**
 * Gives each test of the calling file a migrated PGlite database in its
 * snapshot state. Register it before any `beforeEach` that seeds rows. The
 * file's tests share one engine reset between them; prepared transactions
 * get an engine per test, because their locks outlive a reset.
 */
export function openWorkshopPersistenceDatabasePerTest(
  options?: Parameters<typeof createWorkshopPGliteTestDatabase>[0],
): WorkshopPersistenceHarness {
  const fileDatabase = options?.preparedTransactions ? undefined : shareWorkshopPGliteDatabaseAcrossFile();
  let current: WorkshopPGliteTestDatabase | undefined;
  beforeEach(async () => {
    current = fileDatabase ? await fileDatabase.reset() : await createWorkshopPGliteTestDatabase(options);
  });
  afterEach(async () => {
    const open = current;
    current = undefined;
    // The shared engine closes after the file's last test.
    if (!fileDatabase) await open?.close();
  });
  const opened = () => {
    if (!current) throw new Error('The Workshop test database is open only inside a test');
    return current;
  };
  const execute: WorkshopDatabaseExecutor = (operation, environment) => (
    opened().execute(operation, environment)
  );
  return Object.freeze({
    get database() {
      return opened().database;
    },
    execute,
    inTransaction: (operation) => execute((database) => database.transaction(operation)),
  });
}

type PublisherProfileSeed = Parameters<typeof seedWorkshopPublisherProfile>[1];
type RoleGrantSeed = Omit<Parameters<typeof seedWorkshopRoleGrant>[1], 'profileId'>;

type WorkshopAccountSeed = PublisherProfileSeed & Readonly<{
  /** Seeds the profile's quota usage row; every live profile owns one. Default `true`. */
  usage?: boolean | Omit<Parameters<typeof seedWorkshopProfileUsage>[1], 'profileId'>;
  roleGrants?: readonly RoleGrantSeed[];
}>;

/**
 * Publisher profiles with their usage rows and role grants. All profiles are
 * written before any usage row or grant, so a grant may name another profile.
 */
export async function seedWorkshopAccounts(
  target: WorkshopFixtureTarget,
  accounts: readonly WorkshopAccountSeed[],
): Promise<void> {
  for (const { usage: _usage, roleGrants: _roleGrants, ...profile } of accounts) {
    await seedWorkshopPublisherProfile(target, profile);
  }
  for (const { profileId, usage = true } of accounts) {
    if (usage === false) continue;
    await seedWorkshopProfileUsage(target, { ...(usage === true ? {} : usage), profileId });
  }
  for (const { profileId, roleGrants = [] } of accounts) {
    for (const grant of roleGrants) await seedWorkshopRoleGrant(target, { ...grant, profileId });
  }
}

type EncodedWorkshopDraft = Readonly<{
  envelope: unknown;
  contentHash: string;
  payloadBytes: number;
}>;

/** A current-version authoring Draft envelope with its canonical hash and byte size. */
export function encodeWorkshopDraft(data: AuthoringDraftData): EncodedWorkshopDraft {
  const envelope = authoringDraftCodec.encode(data);
  const identity = canonicalJsonIdentity(envelope);
  return Object.freeze({ envelope, contentHash: identity.sha256, payloadBytes: identity.payloadBytes });
}

/**
 * An owner's MOD with one open `draft` work item, its authoring Draft and the
 * unpublished quota the Draft holds, as package creation leaves them.
 */
export async function seedWorkshopModDraft(
  transaction: WorkshopDatabaseTransaction,
  seed: Readonly<{
    packageRecordId: string;
    workItemId: string;
    draftId: string;
    slug: string;
    ownerProfileId: string;
    publisherId: string;
    draft: EncodedWorkshopDraft;
    revision?: number;
  }>,
): Promise<void> {
  const { packageRecordId, workItemId, draftId, ownerProfileId, draft } = seed;
  await seedWorkshopPackage(transaction, {
    packageRecordId,
    slug: seed.slug,
    ownerProfileId,
    publisherId: seed.publisherId,
  });
  await seedWorkshopVersionWorkflow(transaction, {
    workItemId,
    packageRecordId,
    status: 'draft',
    createdByProfileId: ownerProfileId,
  });
  await seedWorkshopAuthoringDraft(transaction, {
    draftId,
    workItemId,
    ...(seed.revision === undefined ? {} : { revision: seed.revision }),
    contentEnvelope: draft.envelope,
    contentHash: draft.contentHash,
    payloadBytes: draft.payloadBytes,
    createdByProfileId: ownerProfileId,
  });
  await seedWorkshopUnpublishedQuotaAllocation(transaction, {
    packageRecordId,
    workItemId,
    contentOwnerProfileId: ownerProfileId,
    contentBytes: draft.payloadBytes,
  });
}

/** The placeholder signed manifest a seeded release carries; tests never read it. */
const placeholderReleaseManifest = Object.freeze({ schemaVersion: 1, payload: {}, signature: {} });

/**
 * A Preview PackageRelease signed with the placeholder manifest, whose
 * manifest hash is its content hash.
 */
export async function seedWorkshopPackageRelease(
  target: WorkshopFixtureTarget,
  seed:
    & Pick<
      typeof workshopPackageReleases.$inferInsert,
      | 'releaseId' | 'releasePublicationId' | 'buildId' | 'packageRecordId' | 'contentHash'
      | 'version' | 'displayName' | 'summary' | 'artifactObjectId' | 'publishedAt'
    >
    & Partial<typeof workshopPackageReleases.$inferInsert>,
): Promise<void> {
  const values: typeof workshopPackageReleases.$inferInsert = {
    tags: [],
    environment: 'preview',
    manifestEnvelope: placeholderReleaseManifest,
    manifestHash: seed.contentHash,
    manifestByteLength: 1,
    signatureAlgorithm: 'Ed25519',
    signingKeyId: 'preview-key',
    trustDomain: 'preview',
    ...seed,
  };
  if ('insert' in target) {
    await target.insert(workshopPackageReleases).values(values);
  } else {
    await target.execute((database) => database.insert(workshopPackageReleases).values(values));
  }
}

/**
 * A normalized private image in the `ready` upload state, written through the
 * same reservation, normalization and quota-release steps as a real upload so
 * every quota and transition trigger stays enabled.
 */
export async function seedReadyPrivateImage(
  database: Pick<PGlite, 'transaction'>,
  input: Readonly<{
    ownerProfileId: string;
    packageRecordId: string;
    draftId: string;
    uploadIntentId: string;
    clientRequestId: string;
    privateObjectId: string;
    sha256: string;
    sourceBytes: number;
    normalizedBytes: number;
    etag: string;
    uploadDeadlineAt?: Date;
  }>,
): Promise<void> {
  const { ownerProfileId, uploadIntentId, privateObjectId, sourceBytes } = input;
  const peakReservationBytes = sourceBytes + WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES;
  const uploadDeadlineAt = input.uploadDeadlineAt
    ?? new Date(Date.now() + WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS);
  const createdAt = new Date(uploadDeadlineAt.getTime() - WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS);
  await database.transaction(async (transaction) => {
    await transaction.query(`
      update workshop_profile_usage
      set private_blob_reserved_bytes = private_blob_reserved_bytes + $2
      where profile_id = $1
    `, [ownerProfileId, peakReservationBytes]);
    await transaction.query(`
      insert into workshop_image_upload_intents (
        upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
        environment, state, declared_byte_length, declared_media_type,
        reserved_bytes, private_object_id, upload_deadline_at, created_at, updated_at
      ) values ($1, $2, $3, $4, $5, 'preview', 'reserved', $6, 'image/png', $7, $8, $9, $10, $10)
    `, [
      uploadIntentId, input.clientRequestId, ownerProfileId, input.packageRecordId,
      input.draftId, sourceBytes, peakReservationBytes, privateObjectId,
      uploadDeadlineAt, createdAt,
    ]);
    await transaction.query(`
      update workshop_image_upload_intents
      set state = 'processing', reserved_bytes = $2, updated_at = now()
      where upload_intent_id = $1
    `, [uploadIntentId, WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES]);
    await transaction.query(`
      update workshop_profile_usage
      set private_blob_reserved_bytes = private_blob_reserved_bytes - $2
      where profile_id = $1
    `, [ownerProfileId, sourceBytes]);
    await transaction.query(`
      insert into workshop_private_image_objects (
        private_object_id, source_upload_intent_id, owner_profile_id, package_record_id,
        environment, pathname, blob_id, sha256, normalizer_version,
        width, height, byte_length, blur_data_url
      ) values (
        $1, $2, $3, $4, 'preview', $5, $6, $7, 'static-lossless-webp-v3',
        64, 64, $8, 'data:image/webp;base64,AAAA'
      )
    `, [
      privateObjectId, uploadIntentId, ownerProfileId, input.packageRecordId,
      `packages/${input.packageRecordId}/drafts/${input.draftId}/assets/${privateObjectId}/${input.sha256}.webp`,
      `sha256:${input.sha256}`, input.sha256, input.normalizedBytes,
    ]);
    await transaction.query(`
      update workshop_profile_usage
      set private_blob_reserved_bytes = private_blob_reserved_bytes - $2,
          unpublished_private_blob_bytes = unpublished_private_blob_bytes + $3
      where profile_id = $1
    `, [ownerProfileId, WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES, input.normalizedBytes]);
    await transaction.query(`
      update workshop_image_upload_intents
      set reserved_bytes = 0, quota_released_at = now(), updated_at = now()
      where upload_intent_id = $1
    `, [uploadIntentId]);
    await transaction.query(`
      update workshop_private_image_objects
      set state = 'active', blob_url = $2, etag = $3, unreferenced_at = now(), updated_at = now()
      where private_object_id = $1
    `, [privateObjectId, `https://private.example/${privateObjectId}`, input.etag]);
    await transaction.query(`
      update workshop_image_upload_intents
      set state = 'ready', ready_at = now(), updated_at = now()
      where upload_intent_id = $1
    `, [uploadIntentId]);
  });
}

/**
 * Request identity that resolves every request to one existing actor and runs
 * its callback in a fresh transaction, as the authenticated route would.
 */
export function createFixedActorRequestIdentity(
  actor: WorkshopActor,
  inTransaction: RunInTransaction,
): WorkshopRequestIdentity<WorkshopDatabaseTransaction> {
  return {
    readActor: async () => actor,
    async withExistingActor(_request, callback) {
      const result = await inTransaction((transaction) => callback(actor, transaction));
      return { actor, created: false, lookupKeyRotated: false, result };
    },
    async withMutationActor(_request, mutation) {
      const decision = await inTransaction((transaction) => mutation(actor, transaction));
      if (decision.status === 'rollback') throw decision.error;
      return { actor, created: false, lookupKeyRotated: false, result: decision.value };
    },
  };
}
