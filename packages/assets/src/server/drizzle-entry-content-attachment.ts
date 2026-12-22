import 'server-only';

import type { PackageReleaseEnvironment } from '@daoyuan/domain/mod-content/release-identity';
import type { PreparedPatch } from './persistence';
import { createHash } from 'node:crypto';

import { workshopEntryId, workshopEntryUuid } from '@daoyuan/content/workshop-identity';
import { WorkshopImageError } from '@daoyuan/domain/assets';
import { markExpectedRejection } from '@daoyuan/monitoring/expected-rejection';
import {
  isNativeEntryResourceVersion,
  type EntryContentSourceV1,
  type WorkshopEntryResourceKind,
} from '@daoyuan/domain/entry-content/resource';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  WORKSHOP_STORED_ENTRY_RESOURCE_KINDS,
  workshopImageUploadIntents,
  workshopPrivateImageObjects,
} from '@daoyuan/database/workshop/schema';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

import {
  ENTRY_RESOURCE_KIND,
  lockLiveEntryContentObject,
  entryKindOfStored,
} from './drizzle-entry-content-primitives';

/**
 * Attaching ready entry-content uploads inside a Draft CAS. The single attach
 * command and structural Draft commands that create entries from uploads
 * (Tavern import) share these steps, so every attachment admits, binds and
 * settles its intent the same way and one command's attachments commit with
 * its Draft revision or not at all.
 */

type ReadTransaction = Pick<WorkshopDatabaseTransaction, 'select'>;

type IntentOwner = Readonly<{
  ownerProfileId: string;
  environment: PackageReleaseEnvironment;
}>;

/** The idempotency key of one attaching command, stored on each intent it attaches. */
export function entryContentAttachmentFingerprint(command: unknown): string {
  return createHash('sha256').update(JSON.stringify(command)).digest('hex');
}

/** A locked ready upload and the Draft source it binds. */
export type AttachableEntryContent = Readonly<{
  uploadIntentId: string;
  type: WorkshopEntryResourceKind;
  source: EntryContentSourceV1;
}>;

type AttachableEntryContentRecord = IntentOwner & Readonly<{
  draftId: string;
  /** The package of the Draft locked by the enclosing CAS. */
  packageRecordId: string;
  attachedAt: Date;
  /** The script flag also governs attaching an already uploaded script. */
  scriptAuthoringEnabled: boolean;
  patchResource?: PreparedPatch;
}>;

const referenceableContent = Effect.fn('assets.referenceable-content')(function* (
  record: AttachableEntryContentRecord,
  kind: typeof workshopImageUploadIntents.$inferSelect.resourceKind,
  object: typeof workshopPrivateImageObjects.$inferSelect | undefined,
) {
  const type = entryKindOfStored(kind);
  if (type === 'script' && !record.scriptAuthoringEnabled) return yield* Effect.fail(new WorkshopImageError(
    'SCRIPT_AUTHORING_UNAVAILABLE',
    'Script authoring is not available',
  ));
  // Unlike an image, an equal resource may already back other entries.
  if (
    !object
    || object.resourceKind !== kind
    || object.entryContentVersion === null
    || (record.patchResource
      ? type !== record.patchResource.resourceKind || object.entryContentVersion !== record.patchResource.contentVersion
        || object.blobId !== record.patchResource.blobId
      : !isNativeEntryResourceVersion(object.entryContentVersion))
    || object.state !== 'active'
    || object.quotaReleasedAt !== null
  ) {
    return yield* Effect.fail(new WorkshopImageError(
      'PRIVATE_IMAGE_NOT_AVAILABLE',
      'The entry-content resource is not referenceable',
    ));
  }
  return {
    type,
    source: {
      kind: 'draft_private' as const,
      privateObjectId: object.privateObjectId,
      blobId: object.blobId,
      byteLength: object.byteLength,
    },
  };
});

/** A deduplication hit has no intent. Recheck the live object under the Draft lock. */
export const lockReusablePatch = Effect.fn('assets.lock-reusable-patch')(function* (
  transaction: ReadTransaction,
  record: AttachableEntryContentRecord,
  patch: NonNullable<AttachableEntryContentRecord['patchResource']>,
) {
  const object = yield* lockLiveEntryContentObject(transaction, { ...patch, packageRecordId: record.packageRecordId });
  return yield* referenceableContent(record, ENTRY_RESOURCE_KIND[patch.resourceKind], object);
});

function canonicalizeUuid(value: string): string {
  return value.toLowerCase();
}

/**
 * Locks several uploads for one command in deterministic intent/object order,
 * so concurrent commands never wait on each other's rows crosswise, and
 * returns them in the requested order. Any refused upload refuses the whole
 * command.
 */
export const lockAttachableEntryContents = Effect.fn('assets.lock-attachable-entry-contents')(function* (
  transaction: ReadTransaction,
  record: AttachableEntryContentRecord & Readonly<{ uploadIntentIds: readonly string[] }>,
): Effect.fn.Return<readonly AttachableEntryContent[], unknown> {
  if (record.uploadIntentIds.length === 0) return [];
  const canonicalIds = record.uploadIntentIds.map(canonicalizeUuid);
  if (new Set(canonicalIds).size !== canonicalIds.length) {
    return yield* Effect.fail(new WorkshopImageError(
      'UPLOAD_INTENT_STATE_CONFLICT',
      'One entry-content upload cannot be attached twice',
    ));
  }
  const orderedIds = [...canonicalIds].sort();
  const intentRows = yield* awaitPort(transaction
    .select()
    .from(workshopImageUploadIntents)
    .where(and(
      inArray(workshopImageUploadIntents.uploadIntentId, orderedIds),
      inArray(workshopImageUploadIntents.resourceKind, WORKSHOP_STORED_ENTRY_RESOURCE_KINDS),
      eq(workshopImageUploadIntents.ownerProfileId, record.ownerProfileId),
      eq(workshopImageUploadIntents.draftId, record.draftId),
      eq(workshopImageUploadIntents.environment, record.environment),
    ))
    .orderBy(asc(workshopImageUploadIntents.uploadIntentId))
    .for('update'));
  const intentsById = new Map(
    intentRows.map((row) => [canonicalizeUuid(row.uploadIntentId), row]),
  );

  const orderedObjectIds = [...new Set(
    intentRows
      .filter((row) => (
        row.packageRecordId === record.packageRecordId
        && row.state === 'ready'
        && row.resolvedPrivateObjectId !== null
      ))
      .map((row) => canonicalizeUuid(row.resolvedPrivateObjectId!)),
  )].sort();
  const objectRows = orderedObjectIds.length === 0
    ? []
    : (yield* awaitPort(transaction
        .select()
        .from(workshopPrivateImageObjects)
        .where(and(
          inArray(workshopPrivateImageObjects.privateObjectId, orderedObjectIds),
          eq(workshopPrivateImageObjects.packageRecordId, record.packageRecordId),
          eq(workshopPrivateImageObjects.environment, record.environment),
        ))
        .orderBy(asc(workshopPrivateImageObjects.privateObjectId))
        .for('update')));
  const objectsById = new Map(
    objectRows.map((row) => [canonicalizeUuid(row.privateObjectId), row]),
  );

  const locked = new Map<string, AttachableEntryContent>();
  for (const uploadIntentId of orderedIds) {
    const intent = intentsById.get(uploadIntentId);
    if (!intent) return yield* Effect.fail(markExpectedRejection(new WorkshopImageError(
      'UPLOAD_INTENT_NOT_FOUND',
      'The requested entry-content upload does not exist',
    )));
    if (intent.packageRecordId !== record.packageRecordId) return yield* Effect.fail(new WorkshopImageError(
      'UPLOAD_INTENT_NOT_FOUND',
      'The requested entry-content upload does not exist',
    ));
    if (intent.state !== 'ready' || intent.resolvedPrivateObjectId === null) {
      const error = new WorkshopImageError(
        'UPLOAD_INTENT_STATE_CONFLICT',
        'The entry-content upload is not ready to attach',
      );
      if (intent.state === 'expired') markExpectedRejection(error);
      return yield* Effect.fail(error);
    }
    if (intent.uploadDeadlineAt <= record.attachedAt) return yield* Effect.fail(markExpectedRejection(new WorkshopImageError(
      'UPLOAD_INTENT_EXPIRED',
      'The entry-content upload has expired before attachment',
    )));
    const object = objectsById.get(canonicalizeUuid(intent.resolvedPrivateObjectId));
    locked.set(uploadIntentId, Object.freeze({
      uploadIntentId: intent.uploadIntentId,
      ...yield* referenceableContent(record, intent.resourceKind, object),
    }));
  }
  return canonicalIds.map((uploadIntentId) => locked.get(uploadIntentId)!);
});

/**
 * Settles attached intents after the Draft write, keyed by the command's
 * fingerprint so a retried command replays. Throws (rolling back the Draft
 * write) when an intent expired before the commit.
 */
export const markEntryContentsAttached = Effect.fn('assets.mark-entry-contents-attached')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: Readonly<{
    attachments: readonly Readonly<{ uploadIntentId: string; entryId: string }>[];
    attachmentFingerprint: string;
    draftRevision: number;
    attachedAt: Date;
  }>,
): Effect.fn.Return<void, unknown> {
  if (record.attachments.length === 0) return;
  if (record.attachments.length === 1) {
    const { uploadIntentId, entryId } = record.attachments[0]!;
    const [attached] = yield* awaitPort(transaction.update(workshopImageUploadIntents).set({
      state: 'attached',
      attachmentFingerprint: record.attachmentFingerprint,
      attachedEntryId: workshopEntryUuid(entryId),
      attachedDraftRevision: record.draftRevision,
      attachedAt: record.attachedAt,
      updatedAt: record.attachedAt,
    }).where(and(
      eq(workshopImageUploadIntents.uploadIntentId, canonicalizeUuid(uploadIntentId)),
      eq(workshopImageUploadIntents.state, 'ready'),
      sql`${workshopImageUploadIntents.uploadDeadlineAt} > clock_timestamp()`,
    )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId }));
    if (!attached) return yield* Effect.fail(markExpectedRejection(new WorkshopImageError(
      'UPLOAD_INTENT_EXPIRED',
      'The entry-content upload expired before the attachment committed',
    )));
    return;
  }

  const orderedAttachments = record.attachments
    .map(({ uploadIntentId, entryId }) => ({
      uploadIntentId: canonicalizeUuid(uploadIntentId),
      entryUuid: workshopEntryUuid(entryId),
    }))
    .sort((left, right) => compareUtf16CodeUnits(left.uploadIntentId, right.uploadIntentId));
  const values = orderedAttachments.map(
    ({ uploadIntentId, entryUuid: targetEntryUuid }) => sql`(${uploadIntentId}::uuid, ${targetEntryUuid}::uuid)`,
  );
  const attached = yield* awaitPort(transaction.execute(sql`
    update ${workshopImageUploadIntents} as intent
    set state = 'attached',
      attachment_fingerprint = ${record.attachmentFingerprint},
      attached_entry_id = attachment.entry_id,
      attached_draft_revision = ${record.draftRevision},
      attached_at = ${record.attachedAt},
      updated_at = ${record.attachedAt}
    from (values ${sql.join(values, sql`, `)}) as attachment(upload_intent_id, entry_id)
    where intent.upload_intent_id = attachment.upload_intent_id
      and intent.state = 'ready'
      and intent.upload_deadline_at > clock_timestamp()
    returning intent.upload_intent_id
  `));
  if (attached.rows.length !== orderedAttachments.length) {
    return yield* Effect.fail(markExpectedRejection(new WorkshopImageError(
      'UPLOAD_INTENT_EXPIRED',
      'The entry-content upload expired before the attachment committed',
    )));
  }
});

/** How a command's intents stand before it runs. */
export type EntryContentAttachmentReplay =
  | Readonly<{ kind: 'none' }>
  /** The same command already committed: every intent attached at one revision. */
  | Readonly<{ kind: 'replay'; revision: number; entryIds: readonly string[] }>
  /** Some intent is attached, but not by this command. */
  | Readonly<{ kind: 'conflict' }>;

/**
 * Reads whether a command (by fingerprint) already attached its intents. A
 * command with no attached intent runs; one whose intents all carry its
 * fingerprint at one revision replays; anything else is a settled conflict.
 */
export const readEntryContentAttachmentReplay = Effect.fn('assets.read-entry-content-attachment-replay')(function* (
  transaction: ReadTransaction,
  record: IntentOwner & Readonly<{
    draftId: string;
    uploadIntentIds: readonly string[];
    /** Single attachment only replays intents of the authorized package and Draft. */
    packageRecordId?: string;
    attachmentFingerprint: string;
  }>,
): Effect.fn.Return<EntryContentAttachmentReplay, unknown> {
  if (record.uploadIntentIds.length === 0) return { kind: 'none' };
  const canonicalIds = record.uploadIntentIds.map(canonicalizeUuid);
  const rows = yield* awaitPort(transaction
    .select({
      uploadIntentId: workshopImageUploadIntents.uploadIntentId,
      state: workshopImageUploadIntents.state,
      draftId: workshopImageUploadIntents.draftId,
      attachmentFingerprint: workshopImageUploadIntents.attachmentFingerprint,
      attachedEntryId: workshopImageUploadIntents.attachedEntryId,
      attachedDraftRevision: workshopImageUploadIntents.attachedDraftRevision,
    })
    .from(workshopImageUploadIntents)
    .where(and(
      inArray(workshopImageUploadIntents.uploadIntentId, canonicalIds),
      inArray(workshopImageUploadIntents.resourceKind, WORKSHOP_STORED_ENTRY_RESOURCE_KINDS),
      eq(workshopImageUploadIntents.ownerProfileId, record.ownerProfileId),
      eq(workshopImageUploadIntents.environment, record.environment),
      record.packageRecordId === undefined ? undefined : and(
        eq(workshopImageUploadIntents.packageRecordId, record.packageRecordId),
        eq(workshopImageUploadIntents.draftId, record.draftId),
      ),
    )));
  const byId = new Map(rows.map((row) => [canonicalizeUuid(row.uploadIntentId), row]));
  const attached = canonicalIds.map((uploadIntentId) => byId.get(uploadIntentId))
    .filter((row) => row?.state === 'attached');
  if (attached.length === 0) return { kind: 'none' };
  if (attached.length !== canonicalIds.length) return { kind: 'conflict' };
  const revision = attached[0]!.attachedDraftRevision;
  const entryIds: string[] = [];
  for (const row of attached) {
    if (
      row!.draftId !== record.draftId
      || row!.attachmentFingerprint !== record.attachmentFingerprint
      || row!.attachedEntryId === null
      || row!.attachedDraftRevision === null
      || row!.attachedDraftRevision !== revision
    ) {
      return { kind: 'conflict' };
    }
    entryIds.push(workshopEntryId(row!.attachedEntryId));
  }
  return { kind: 'replay', revision: revision!, entryIds };
});
