import 'server-only';

import { WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES } from '@daoyuan/domain/assets';
import { scheduleAssetGcCleanup } from '@daoyuan/database/workshop/cleanup-outbox';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopImageNormalizationPermits,
  workshopImageUploadIntents,
  workshopPrivateImageObjects,
  workshopProfileUsage,
} from '@daoyuan/database/workshop/schema';
import { and, eq, isNull } from 'drizzle-orm';

import { entryContentObjectHeldByReadyUpload } from './drizzle-entry-content-primitives';
import {
  classifyExpiredUpload,
  lockMaintenanceLedgers,
} from './drizzle-persistence-primitives';
import type { ExpireUploadRecord } from './persistence';

type DrizzleUploadExpirationResult =
  | Readonly<{
      status: 'completed';
      uploadIntentId: string;
      gcOutboxId: string | null;
    }>
  | Readonly<{ status: 'not_found' }>
  | Readonly<{ status: 'state_conflict' }>
  | Readonly<{ status: 'not_due'; retryAt: Date }>
  | Readonly<{ status: 'lease_held'; retryAt: Date }>;

type UploadIntentRow = typeof workshopImageUploadIntents.$inferSelect;
type PrivateObjectRow = typeof workshopPrivateImageObjects.$inferSelect;

/**
 * Entry-content intents reserve exactly their declared bytes and may resolve
 * to an equal object they do not own. A ready intent settles the object it
 * resolved to, owned or reused: that object enters GC only while no reference
 * and no other ready upload holds it, so whichever holder settles last
 * releases it.
 */
function settleEntryContentObject(
  intent: UploadIntentRow,
  object: PrivateObjectRow | undefined,
  heldByOtherUpload: boolean,
): Readonly<{ transitionObject: boolean; scheduleObjectGc: boolean }> {
  const settled = (transitionObject: boolean, scheduleObjectGc: boolean) => ({ transitionObject, scheduleObjectGc });
  if (intent.state === 'reserved') {
    if (object || intent.reservedBytes !== intent.declaredByteLength) {
      throw new Error('Workshop reserved entry-content allocation is inconsistent');
    }
    return settled(false, false);
  }
  if (intent.state === 'processing') {
    if (!object) {
      if (intent.reservedBytes !== intent.declaredByteLength) {
        throw new Error('Workshop processing entry-content reservation is inconsistent');
      }
      return settled(false, false);
    }
    if (
      !['planned', 'pending_delete', 'deleted'].includes(object.state)
      || object.referenceCount !== 0
      || intent.reservedBytes !== 0
      || intent.quotaReleasedAt === null
    ) {
      throw new Error('Workshop processing entry-content object allocation is inconsistent');
    }
    return settled(object.state === 'planned', object.state !== 'deleted');
  }
  if (intent.reservedBytes !== 0 || intent.quotaReleasedAt === null) {
    throw new Error('Workshop ready entry-content allocation is inconsistent');
  }
  if (!object || !['active', 'pending_delete', 'deleted'].includes(object.state)) {
    throw new Error('Workshop ready entry-content object allocation is inconsistent');
  }
  if (object.state === 'active' && (object.referenceCount > 0 || heldByOtherUpload)) return settled(false, false);
  return settled(object.state === 'active', object.state !== 'deleted');
}

type ExpireDrizzleWorkshopImageUploadInput = ExpireUploadRecord & Readonly<{
  cause: 'cancel' | 'deadline';
  ownerProfileId?: string;
  expectedStates?: readonly ('reserved' | 'processing' | 'ready')[];
}>;

/**
 * Owns the one current transition that terminates a short-lived upload intent.
 * The caller chooses only whether the persisted deadline must be observed;
 * quota, permit, canonical-object and GC handoff settlement stay identical.
 */
export async function expireDrizzleWorkshopImageUpload(
  transaction: WorkshopDatabaseTransaction,
  input: ExpireDrizzleWorkshopImageUploadInput,
): Promise<DrizzleUploadExpirationResult> {
  const [preliminaryIntent] = await transaction
    .select()
    .from(workshopImageUploadIntents)
    .where(and(
      eq(workshopImageUploadIntents.uploadIntentId, input.uploadIntentId),
      eq(workshopImageUploadIntents.environment, input.environment),
      input.ownerProfileId === undefined
        ? undefined
        : eq(workshopImageUploadIntents.ownerProfileId, input.ownerProfileId),
    ));
  if (!preliminaryIntent) return Object.freeze({ status: 'not_found' as const });

  const ledgers = await lockMaintenanceLedgers(
    transaction,
    preliminaryIntent.packageRecordId === null ? [] : [preliminaryIntent.packageRecordId],
    [preliminaryIntent.ownerProfileId],
  );
  const [intent] = await transaction
    .select()
    .from(workshopImageUploadIntents)
    .where(and(
      eq(workshopImageUploadIntents.uploadIntentId, input.uploadIntentId),
      eq(workshopImageUploadIntents.environment, input.environment),
      eq(workshopImageUploadIntents.ownerProfileId, preliminaryIntent.ownerProfileId),
    ))
    .for('update');
  if (!intent) return Object.freeze({ status: 'not_found' as const });
  if (
    input.expectedStates !== undefined
    && !input.expectedStates.some((state) => state === intent.state)
  ) {
    return Object.freeze({ status: 'state_conflict' as const });
  }
  if (intent.state === 'expired') {
    return Object.freeze({
      status: 'completed' as const,
      uploadIntentId: intent.uploadIntentId,
      gcOutboxId: null,
    });
  }
  if (!['reserved', 'processing', 'ready'].includes(intent.state)) {
    return Object.freeze({ status: 'state_conflict' as const });
  }
  if (
    input.cause === 'cancel'
    && intent.state === 'processing'
    && intent.uploadDeadlineAt > input.now
  ) {
    return Object.freeze({
      status: 'lease_held' as const,
      retryAt: intent.uploadDeadlineAt,
    });
  }
  if (input.cause === 'deadline') {
    const eligibility = classifyExpiredUpload(intent, input);
    if (eligibility.status === 'terminal') {
      return Object.freeze({ status: 'state_conflict' as const });
    }
    if (eligibility.status !== 'due') return eligibility;
  }

  await transaction
    .select({ permitId: workshopImageNormalizationPermits.permitId })
    .from(workshopImageNormalizationPermits)
    .where(eq(workshopImageNormalizationPermits.uploadIntentId, intent.uploadIntentId))
    .for('update');
  // A ready entry-content intent settles the object it resolved to, which a
  // deduplicated upload does not own.
  const objectId = intent.resourceKind !== 'image' && intent.state === 'ready'
    ? intent.resolvedPrivateObjectId ?? intent.privateObjectId
    : intent.privateObjectId;
  const [object] = await transaction
    .select()
    .from(workshopPrivateImageObjects)
    .where(eq(workshopPrivateImageObjects.privateObjectId, objectId))
    .for('update');

  let transitionObject = false;
  let scheduleObjectGc = false;
  if (intent.resourceKind !== 'image') {
    const heldByOtherUpload = object?.state === 'active' && object.referenceCount === 0
      && await entryContentObjectHeldByReadyUpload(transaction, object.privateObjectId, intent.uploadIntentId);
    ({ transitionObject, scheduleObjectGc } = settleEntryContentObject(intent, object, heldByOtherUpload));
  } else if (intent.state === 'reserved') {
    if (
      object
      || intent.reservedBytes
        !== intent.declaredByteLength + WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES
    ) {
      throw new Error('Workshop reserved upload allocation is inconsistent');
    }
  } else if (intent.state === 'processing') {
    if (object) {
      if (
        !['planned', 'pending_delete', 'deleted'].includes(object.state)
        || object.referenceCount !== 0
        || intent.reservedBytes !== 0
        || intent.quotaReleasedAt === null
      ) {
        throw new Error('Workshop processing upload object allocation is inconsistent');
      }
      if (object.state === 'deleted' && object.quotaReleasedAt === null) {
        throw new Error('Workshop deleted upload object allocation is inconsistent');
      }
      if (object.state !== 'deleted' && object.quotaReleasedAt !== null) {
        throw new Error('Workshop retained upload object allocation is inconsistent');
      }
      transitionObject = object.state === 'planned';
      scheduleObjectGc = object.state !== 'deleted';
    } else if (intent.reservedBytes !== WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES) {
      throw new Error('Workshop processing upload reservation is inconsistent');
    }
  } else {
    if (
      !object
      || !['active', 'pending_delete', 'deleted'].includes(object.state)
      || object.referenceCount !== 0
      || intent.reservedBytes !== 0
      || intent.quotaReleasedAt === null
    ) {
      throw new Error('Workshop ready upload object allocation is inconsistent');
    }
    if ((object.state === 'deleted') !== (object.quotaReleasedAt !== null)) {
      throw new Error('Workshop ready upload quota allocation is inconsistent');
    }
    transitionObject = object.state === 'active';
    scheduleObjectGc = object.state !== 'deleted';
  }

  const usage = ledgers.get(intent.ownerProfileId);
  if (!usage || usage.privateBlobReservedBytes < intent.reservedBytes) {
    throw new Error('Workshop upload reservation ledger is inconsistent');
  }
  if (intent.reservedBytes > 0) {
    await transaction.update(workshopProfileUsage).set({
      privateBlobReservedBytes: usage.privateBlobReservedBytes - intent.reservedBytes,
      updatedAt: input.now,
    }).where(eq(workshopProfileUsage.profileId, intent.ownerProfileId));
  }
  const [expired] = await transaction.update(workshopImageUploadIntents).set({
    state: 'expired',
    reservedBytes: 0,
    quotaReleasedAt: intent.quotaReleasedAt ?? input.now,
    expiredAt: input.now,
    leaseId: null,
    leaseAcquiredAt: null,
    updatedAt: input.now,
  }).where(and(
    eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
    eq(workshopImageUploadIntents.state, intent.state),
  )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
  if (!expired) throw new Error('Workshop upload expiration lost its intent lock');
  await transaction.delete(workshopImageNormalizationPermits).where(
    eq(workshopImageNormalizationPermits.uploadIntentId, intent.uploadIntentId),
  );

  let gcOutboxId: string | null = null;
  if (object && scheduleObjectGc) {
    if (transitionObject) {
      const [transitioned] = await transaction.update(workshopPrivateImageObjects).set({
        state: 'pending_delete',
        pendingDeleteAt: input.now,
        deleteNextAttemptAt: input.now,
        updatedAt: input.now,
      }).where(and(
        eq(workshopPrivateImageObjects.privateObjectId, object.privateObjectId),
        eq(workshopPrivateImageObjects.state, object.state),
        eq(workshopPrivateImageObjects.referenceCount, 0),
        eq(workshopPrivateImageObjects.ownerProfileId, object.ownerProfileId),
        isNull(workshopPrivateImageObjects.quotaReleasedAt),
      )).returning({ privateObjectId: workshopPrivateImageObjects.privateObjectId });
      if (!transitioned) {
        throw new Error('Workshop upload expiration lost its retained object');
      }
    }
    const handoff = await scheduleAssetGcCleanup(transaction, {
      outboxId: input.gcOutboxId,
      privateObjectId: object.privateObjectId,
      availableAt: input.now,
    });
    gcOutboxId = handoff.created ? handoff.outboxId : null;
  }
  return Object.freeze({
    status: 'completed' as const,
    uploadIntentId: intent.uploadIntentId,
    gcOutboxId,
  });
}
