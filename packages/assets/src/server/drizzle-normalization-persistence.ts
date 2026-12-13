import 'server-only';

import { markExpectedRejection } from '@daoyuan/monitoring/expected-rejection';
import {
  WORKSHOP_IMAGE_NORMALIZATION_ACCOUNT_CONCURRENCY,
  WORKSHOP_IMAGE_NORMALIZATION_GLOBAL_CONCURRENCY,
  WorkshopImageError,
  workshopSourceImageMediaTypeSchema,
} from '@daoyuan/domain/assets';
import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
} from '@daoyuan/domain/normalized-image';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopImageUploadIntents,
  workshopPrivateImageObjects,
  workshopProfileUsage,
} from '@daoyuan/database/workshop/schema';
import { and, eq, sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import type { WorkshopAssetDraftPort } from './draft-port';
import {
  activatePlannedObject,
  failure,
  rejection,
  effectivePrivateResourceOwner,
  lockClaimIntent,
  lockClaimLineage,
  lockClaimLineageAndUsage,
  lockEditableDraftScope,
  readAuthorizedDraftPackageScope,
  lockMaintenanceLedgers,
  lockNormalizationSettlementIntent,
  lockUsage,
  mapPrivateObject,
  markIntentFailed,
  markIntentReady,
  sameObjectPlan,
  schedulePlannedObjectDeletion,
  success,
  transferIntentReservation,
} from './drizzle-persistence-primitives';
import { expireDrizzleWorkshopImageUpload } from './drizzle-expiry-persistence';
import type { WorkshopImageNormalizationPersistence } from './persistence';

// The claim holds the owner's usage row, which serializes the owner bound;
// this fixed transaction lock serializes the global bound until it commits.
const NORMALIZATION_CAPACITY_LOCK_KEY = 1_768_199_601;

export function createDrizzleWorkshopImageNormalizationPersistence(
  drafts: WorkshopAssetDraftPort,
): WorkshopImageNormalizationPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    authorizeNormalization(transaction, record) {
      return runPromise(Effect.gen(function* () {
        const [preliminaryIntent] = yield* awaitPort(transaction
          .select()
          .from(workshopImageUploadIntents)
          .where(and(
            eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
            eq(workshopImageUploadIntents.resourceKind, 'image'),
            eq(workshopImageUploadIntents.environment, record.environment),
          )));
        if (!preliminaryIntent) return rejection('UPLOAD_INTENT_NOT_FOUND');
        // Deleting a draft clears the intent's draft foreign key.
        if (preliminaryIntent.draftId === null) return rejection('DRAFT_NOT_EDITABLE');
        const scope = yield* lockEditableDraftScope(
          transaction,
          drafts,
          record.actor,
          preliminaryIntent.draftId,
        );
        if (!scope) return rejection('DRAFT_NOT_EDITABLE');
        if (scope.packageRecordId !== preliminaryIntent.packageRecordId) return failure('DRAFT_NOT_EDITABLE');
        const ownerProfileId = effectivePrivateResourceOwner(record.actor, scope);
        const [intent] = yield* awaitPort(transaction
          .select()
          .from(workshopImageUploadIntents)
          .where(and(
            eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
            eq(workshopImageUploadIntents.ownerProfileId, ownerProfileId),
            eq(workshopImageUploadIntents.environment, record.environment),
            eq(workshopImageUploadIntents.packageRecordId, scope.packageRecordId),
            eq(workshopImageUploadIntents.draftId, preliminaryIntent.draftId),
          ))
          .for('update'));
        if (!intent) return rejection('DRAFT_NOT_EDITABLE');
        if (intent.uploadDeadlineAt <= record.authorizedAt) {
          return rejection('UPLOAD_INTENT_EXPIRED');
        }
        if (intent.state !== 'reserved' || intent.quotaReleasedAt !== null) {
          return failure('UPLOAD_INTENT_STATE_CONFLICT');
        }
        return success(Object.freeze({
          uploadIntentId: intent.uploadIntentId,
          declaredByteLength: intent.declaredByteLength,
          declaredMediaType: workshopSourceImageMediaTypeSchema.parse(intent.declaredMediaType),
          uploadDeadlineAt: intent.uploadDeadlineAt,
        }));
      }));
    },

    rejectNormalization(transaction, record) {
      return runPromise(Effect.gen(function* () {
        const [preliminaryIntent] = yield* awaitPort(transaction
          .select({
            draftId: workshopImageUploadIntents.draftId,
            packageRecordId: workshopImageUploadIntents.packageRecordId,
          })
          .from(workshopImageUploadIntents)
          .where(and(
            eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
            eq(workshopImageUploadIntents.resourceKind, 'image'),
            eq(workshopImageUploadIntents.environment, record.environment),
          )));
        if (!preliminaryIntent?.draftId) return rejection('UPLOAD_INTENT_NOT_FOUND');
        const scope = yield* readAuthorizedDraftPackageScope(
          transaction,
          drafts,
          record.actor,
          preliminaryIntent.draftId,
        );
        if (!scope) return rejection('UPLOAD_INTENT_NOT_FOUND');
        if (scope.packageRecordId !== preliminaryIntent.packageRecordId) return failure('DRAFT_NOT_EDITABLE');
        const result = yield* expireDrizzleWorkshopImageUpload(transaction, {
          environment: record.environment,
          uploadIntentId: record.uploadIntentId,
          now: record.rejectedAt,
          gcOutboxId: record.gcOutboxId,
          cause: 'cancel',
          ownerProfileId: effectivePrivateResourceOwner(record.actor, scope),
          expectedStates: ['reserved'],
        });
        if (result.status === 'not_found') return rejection('UPLOAD_INTENT_NOT_FOUND');
        if (result.status !== 'completed') return failure('UPLOAD_INTENT_STATE_CONFLICT');
        return success(Object.freeze({ gcOutboxId: result.gcOutboxId }));
      }));
    },

    claimNormalization(transaction, record) {
      return runPromise(Effect.gen(function* () {
        const [preliminaryIntent] = yield* awaitPort(transaction
          .select()
          .from(workshopImageUploadIntents)
          .where(and(
            eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
            eq(workshopImageUploadIntents.resourceKind, 'image'),
            eq(workshopImageUploadIntents.environment, record.environment),
          )));
        if (!preliminaryIntent) return rejection('UPLOAD_INTENT_NOT_FOUND');
        if (preliminaryIntent.draftId === null) return rejection('DRAFT_NOT_EDITABLE');
        let usage: Effect.Success<ReturnType<typeof lockUsage>> | undefined;
        const scope = yield* lockEditableDraftScope(
          transaction,
          drafts,
          record.actor,
          preliminaryIntent.draftId,
          lockedScope => Effect.gen(function* () {
            usage = yield* lockUsage(transaction, effectivePrivateResourceOwner(record.actor, lockedScope));
            return usage !== undefined;
          }),
        );
        if (
          !scope
          || scope.packageRecordId !== preliminaryIntent.packageRecordId
          || !usage
        ) {
          return failure('DRAFT_NOT_EDITABLE');
        }
        const ownerProfileId = effectivePrivateResourceOwner(record.actor, scope);
        const [intent] = yield* awaitPort(transaction
          .select()
          .from(workshopImageUploadIntents)
          .where(and(
            eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
            eq(workshopImageUploadIntents.ownerProfileId, ownerProfileId),
            eq(workshopImageUploadIntents.environment, record.environment),
            eq(workshopImageUploadIntents.packageRecordId, scope.packageRecordId),
            eq(workshopImageUploadIntents.draftId, preliminaryIntent.draftId),
          ))
          .for('update'));
        if (!intent) return rejection('DRAFT_NOT_EDITABLE');
        if (intent.uploadDeadlineAt <= record.claimedAt) {
          return rejection('UPLOAD_INTENT_EXPIRED');
        }
        if (intent.state !== 'reserved' || intent.quotaReleasedAt !== null) {
          return failure('UPLOAD_INTENT_STATE_CONFLICT');
        }
        if (
          intent.declaredByteLength !== record.receivedByteLength
          || intent.declaredMediaType !== record.receivedMediaType
        ) {
          return failure(intent.declaredByteLength !== record.receivedByteLength
            ? 'UPLOAD_DECLARED_SIZE_MISMATCH'
            : 'SOURCE_MEDIA_TYPE_MISMATCH');
        }
        const [existingObject] = yield* awaitPort(transaction
          .select({ privateObjectId: workshopPrivateImageObjects.privateObjectId })
          .from(workshopPrivateImageObjects)
          .where(eq(workshopPrivateImageObjects.privateObjectId, intent.privateObjectId))
          .for('update'));
        if (existingObject) return failure('UPLOAD_INTENT_STATE_CONFLICT');
        // Begin reserves the normalized output allowance; an intent begun before
        // that change also reserved its source bytes, which the claim releases.
        const releasedSourceBytes = intent.reservedBytes - WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES;
        if (usage.privateBlobReservedBytes < releasedSourceBytes) {
          return failure('UPLOAD_INTENT_STATE_CONFLICT');
        }
        yield* awaitPort(transaction.execute(sql`select pg_advisory_xact_lock(${NORMALIZATION_CAPACITY_LOCK_KEY})`));
        const [open] = yield* awaitPort(transaction.select({
          global: sql<number>`count(*)::int`,
          owner: sql<number>`(count(*) filter (
            where ${workshopImageUploadIntents.ownerProfileId} = ${intent.ownerProfileId}
          ))::int`,
        }).from(workshopImageUploadIntents).where(and(
          eq(workshopImageUploadIntents.resourceKind, 'image'),
          eq(workshopImageUploadIntents.state, 'processing'),
          eq(workshopImageUploadIntents.environment, intent.environment),
          sql`${workshopImageUploadIntents.uploadDeadlineAt} > now()`,
        )));
        if (
          !open
          || open.global >= WORKSHOP_IMAGE_NORMALIZATION_GLOBAL_CONCURRENCY
          || open.owner >= WORKSHOP_IMAGE_NORMALIZATION_ACCOUNT_CONCURRENCY
        ) {
          return failure('NORMALIZATION_CAPACITY_EXCEEDED');
        }
        const [claimed] = yield* awaitPort(transaction.update(workshopImageUploadIntents).set({
          state: 'processing',
          reservedBytes: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
          updatedAt: record.claimedAt,
        }).where(and(
          eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
          eq(workshopImageUploadIntents.state, 'reserved'),
        )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId }));
        if (!claimed) {
          return yield* Effect.fail(new Error('Workshop normalization claim lost its intent lock'));
        }
        if (releasedSourceBytes > 0) {
          yield* awaitPort(transaction.update(workshopProfileUsage).set({
            privateBlobReservedBytes: usage.privateBlobReservedBytes - releasedSourceBytes,
            updatedAt: record.claimedAt,
          }).where(eq(workshopProfileUsage.profileId, intent.ownerProfileId)));
        }

        return success(Object.freeze({
          kind: 'claimed' as const,
          uploadIntentId: intent.uploadIntentId,
          ownerProfileId: intent.ownerProfileId,
          packageRecordId: scope.packageRecordId,
          draftId: preliminaryIntent.draftId,
          privateObjectId: intent.privateObjectId,
          environment: intent.environment,
          declaredByteLength: intent.declaredByteLength,
          declaredMediaType: workshopSourceImageMediaTypeSchema.parse(intent.declaredMediaType),
          uploadDeadlineAt: intent.uploadDeadlineAt,
        }));
      }));
    },

    planNormalizedImage(transaction, record) {
      return runPromise(Effect.gen(function* () {
        const usage = yield* lockClaimLineageAndUsage(transaction, drafts, record.claim);
        if (!usage) return failure('UPLOAD_INTENT_STATE_CONFLICT');
        const intent = yield* lockClaimIntent(transaction, record.claim, record.plannedAt);
        if (!intent) return failure('UPLOAD_INTENT_STATE_CONFLICT');
        const [existing] = yield* awaitPort(transaction
          .select()
          .from(workshopPrivateImageObjects)
          .where(eq(workshopPrivateImageObjects.privateObjectId, record.claim.privateObjectId))
          .for('update'));
        if (existing) {
          const mapped = mapPrivateObject(existing);
          return intent.reservedBytes === 0
            && intent.quotaReleasedAt !== null
            && sameObjectPlan(mapped, record)
            ? success(mapped)
            : failure('UPLOAD_INTENT_STATE_CONFLICT');
        }
        if (
          intent.reservedBytes !== WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES
          || usage.privateBlobReservedBytes < WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES
        ) {
          return failure('UPLOAD_INTENT_STATE_CONFLICT');
        }
        // The reserved allowance bounds every normalized image, so replacing it
        // with the actual bytes cannot raise the author's total.
        const [planned] = yield* awaitPort(transaction.insert(workshopPrivateImageObjects).values({
          privateObjectId: record.claim.privateObjectId,
          sourceUploadIntentId: record.claim.uploadIntentId,
          ownerProfileId: record.claim.ownerProfileId,
          packageRecordId: record.claim.packageRecordId,
          environment: record.claim.environment,
          state: 'planned',
          pathname: record.pathname,
          blobId: record.metadata.blobId,
          sha256: record.metadata.sha256,
          mimeType: record.metadata.mimeType,
          normalizerVersion: record.metadata.normalizerVersion,
          width: record.metadata.width,
          height: record.metadata.height,
          byteLength: record.metadata.byteLength,
          blurDataUrl: record.metadata.blurDataURL,
          createdAt: record.plannedAt,
          updatedAt: record.plannedAt,
        }).returning());
        if (!planned) return yield* Effect.fail(new Error('Workshop normalized image plan returned no object'));
        yield* awaitPort(transaction.update(workshopProfileUsage).set({
          privateBlobReservedBytes:
            usage.privateBlobReservedBytes - WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
          unpublishedPrivateBlobBytes:
            usage.unpublishedPrivateBlobBytes + record.metadata.byteLength,
          updatedAt: record.plannedAt,
        }).where(eq(workshopProfileUsage.profileId, record.claim.ownerProfileId)));
        if (!(yield* transferIntentReservation(
          transaction,
          record.claim,
          record.plannedAt,
          WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
        ))) {
          return yield* Effect.fail(new Error('Workshop normalized image plan lost its reservation transfer'));
        }
        return success(mapPrivateObject(planned));
      }));
    },

    finalizeNormalization(transaction, record) {
      return runPromise(Effect.gen(function* () {
        if (!(yield* lockClaimLineage(transaction, drafts, record.claim))) {
          return failure('UPLOAD_INTENT_STATE_CONFLICT');
        }
        const intent = yield* lockClaimIntent(transaction, record.claim);
        if (!intent) return failure('UPLOAD_INTENT_STATE_CONFLICT');
        // markIntentReady rechecks the deadline against database time.
        if (record.completedAt >= intent.uploadDeadlineAt) {
          return rejection('UPLOAD_INTENT_EXPIRED');
        }
        const [object] = yield* awaitPort(transaction
          .select()
          .from(workshopPrivateImageObjects)
          .where(and(
            eq(workshopPrivateImageObjects.privateObjectId, record.claim.privateObjectId),
            eq(workshopPrivateImageObjects.ownerProfileId, record.claim.ownerProfileId),
            eq(workshopPrivateImageObjects.packageRecordId, record.claim.packageRecordId),
            eq(workshopPrivateImageObjects.environment, record.claim.environment),
          ))
          .for('update'));
        if (
          !object
          || object.state !== 'planned'
          || object.quotaReleasedAt !== null
          || intent.reservedBytes !== 0
          || intent.quotaReleasedAt === null
        ) {
          return failure('PRIVATE_IMAGE_NOT_AVAILABLE');
        }
        const planned = mapPrivateObject(object);
        if (!sameObjectPlan(planned, {
          claim: record.claim,
          pathname: record.pathname,
          metadata: record.metadata,
          plannedAt: record.completedAt,
        })) {
          return failure('UPLOAD_INTENT_STATE_CONFLICT');
        }
        const activated = yield* activatePlannedObject(transaction, {
          privateObjectId: object.privateObjectId,
          sourceUploadIntentId: intent.uploadIntentId,
          packageRecordId: record.claim.packageRecordId,
          blobUrl: record.blobUrl,
          etag: record.etag,
          activatedAt: record.completedAt,
        });
        if (!activated) return failure('UPLOAD_INTENT_STATE_CONFLICT');
        if (!(yield* markIntentReady(transaction, record.claim, record.completedAt))) {
          return yield* Effect.fail(markExpectedRejection(new WorkshopImageError(
            'UPLOAD_INTENT_EXPIRED',
            'The normalized image upload expired before finalization committed',
          )));
        }
        return success(Object.freeze({
          metadata: mapPrivateObject(activated).metadata,
        }));
      }));
    },

    failNormalization(transaction, record) {
      return runPromise(Effect.gen(function* () {
        const [preliminaryIntent] = yield* awaitPort(transaction
          .select({ packageRecordId: workshopImageUploadIntents.packageRecordId })
          .from(workshopImageUploadIntents)
          .where(and(
            eq(workshopImageUploadIntents.uploadIntentId, record.claim.uploadIntentId),
            eq(workshopImageUploadIntents.privateObjectId, record.claim.privateObjectId),
            eq(workshopImageUploadIntents.ownerProfileId, record.claim.ownerProfileId),
            eq(workshopImageUploadIntents.environment, record.claim.environment),
            eq(workshopImageUploadIntents.state, 'processing'),
          )));
        if (!preliminaryIntent) {
          return failure('UPLOAD_INTENT_STATE_CONFLICT');
        }
        const ledgers = yield* lockMaintenanceLedgers(
          transaction,
          preliminaryIntent.packageRecordId === null ? [] : [preliminaryIntent.packageRecordId],
          [record.claim.ownerProfileId],
        );
        const usage = ledgers.get(record.claim.ownerProfileId);
        if (!usage) return failure('UPLOAD_INTENT_STATE_CONFLICT');
        const intent = yield* lockNormalizationSettlementIntent(transaction, record.claim);
        if (!intent) return failure('UPLOAD_INTENT_STATE_CONFLICT');
        const [plannedObject] = yield* awaitPort(transaction
          .select({
            privateObjectId: workshopPrivateImageObjects.privateObjectId,
            sourceUploadIntentId: workshopPrivateImageObjects.sourceUploadIntentId,
            ownerProfileId: workshopPrivateImageObjects.ownerProfileId,
            environment: workshopPrivateImageObjects.environment,
            state: workshopPrivateImageObjects.state,
            referenceCount: workshopPrivateImageObjects.referenceCount,
            quotaReleasedAt: workshopPrivateImageObjects.quotaReleasedAt,
          })
          .from(workshopPrivateImageObjects)
          .where(eq(workshopPrivateImageObjects.privateObjectId, record.claim.privateObjectId))
          .for('update'));
        if (
          plannedObject
          && (
            plannedObject.sourceUploadIntentId !== record.claim.uploadIntentId
            || plannedObject.privateObjectId !== record.claim.privateObjectId
            || plannedObject.ownerProfileId !== record.claim.ownerProfileId
            || plannedObject.environment !== record.claim.environment
            || plannedObject.state !== 'planned'
            || plannedObject.referenceCount !== 0
            || plannedObject.quotaReleasedAt !== null
            || intent.reservedBytes !== 0
          )
        ) {
          return failure('UPLOAD_INTENT_STATE_CONFLICT');
        }
        const releasedHeadroom = plannedObject ? 0 : WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES;
        if (
          intent.reservedBytes !== releasedHeadroom
          || usage.privateBlobReservedBytes < releasedHeadroom
        ) {
          return failure('UPLOAD_INTENT_STATE_CONFLICT');
        }
        if (releasedHeadroom > 0) {
          yield* awaitPort(transaction.update(workshopProfileUsage).set({
            privateBlobReservedBytes: usage.privateBlobReservedBytes - releasedHeadroom,
            updatedAt: record.failedAt,
          }).where(eq(workshopProfileUsage.profileId, intent.ownerProfileId)));
        }
        if (!(yield* markIntentFailed(
          transaction,
          intent,
          record.failureCode,
          record.failedAt,
        ))) {
          return yield* Effect.fail(new Error('Workshop normalization failure lost its intent lock'));
        }

        const gcOutboxId = plannedObject
          ? (yield* schedulePlannedObjectDeletion(
              transaction,
              plannedObject.privateObjectId,
              record.gcOutboxId,
              record.failedAt,
            ))
          : null;
        return success(Object.freeze({ gcOutboxId }));
      }));
    },
  } satisfies WorkshopImageNormalizationPersistence<WorkshopDatabaseTransaction>);
}
