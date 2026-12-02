import 'server-only';

import { createHash } from 'node:crypto';

import { WorkshopImageError } from '@daoyuan/domain/assets';
import { markExpectedRejection } from '@daoyuan/monitoring/expected-rejection';
import type {
  EntryContentSourceV1,
  WorkshopEntryResourceKind,
} from '@daoyuan/domain/entry-content/resource';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  WORKSHOP_STORED_ENTRY_RESOURCE_KINDS,
  workshopImageUploadIntents,
  workshopPrivateImageObjects,
} from '@daoyuan/database/workshop/schema';
import { and, eq, inArray, sql } from 'drizzle-orm';

import {
  entryKindOfStored,
  entryUuid,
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
  environment: 'preview' | 'production';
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
}>;

/**
 * Locks one owner's ready upload of the locked Draft and its active object.
 * Runs under the Draft lock; throws the authentic image error that refuses it.
 */
async function lockAttachableEntryContent(
  transaction: ReadTransaction,
  record: AttachableEntryContentRecord & Readonly<{ uploadIntentId: string }>,
): Promise<AttachableEntryContent> {
  const [intent] = await transaction
    .select()
    .from(workshopImageUploadIntents)
    .where(and(
      eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
      inArray(workshopImageUploadIntents.resourceKind, WORKSHOP_STORED_ENTRY_RESOURCE_KINDS),
      eq(workshopImageUploadIntents.ownerProfileId, record.ownerProfileId),
      eq(workshopImageUploadIntents.draftId, record.draftId),
      eq(workshopImageUploadIntents.environment, record.environment),
    ))
    .for('update');
  if (!intent) throw markExpectedRejection(new WorkshopImageError(
    'UPLOAD_INTENT_NOT_FOUND',
    'The requested entry-content upload does not exist',
  ));
  if (intent.packageRecordId !== record.packageRecordId) throw new WorkshopImageError(
    'UPLOAD_INTENT_NOT_FOUND',
    'The requested entry-content upload does not exist',
  );
  if (intent.state !== 'ready' || intent.resolvedPrivateObjectId === null) {
    const error = new WorkshopImageError(
      'UPLOAD_INTENT_STATE_CONFLICT',
      'The entry-content upload is not ready to attach',
    );
    if (intent.state === 'expired') markExpectedRejection(error);
    throw error;
  }
  if (intent.uploadDeadlineAt <= record.attachedAt) throw markExpectedRejection(new WorkshopImageError(
    'UPLOAD_INTENT_EXPIRED',
    'The entry-content upload has expired before attachment',
  ));
  const type = entryKindOfStored(intent.resourceKind);
  if (type === 'script' && !record.scriptAuthoringEnabled) throw new WorkshopImageError(
    'SCRIPT_AUTHORING_UNAVAILABLE',
    'Script authoring is not available',
  );
  const [object] = await transaction
    .select()
    .from(workshopPrivateImageObjects)
    .where(and(
      eq(workshopPrivateImageObjects.privateObjectId, intent.resolvedPrivateObjectId),
      eq(workshopPrivateImageObjects.packageRecordId, record.packageRecordId),
      eq(workshopPrivateImageObjects.environment, record.environment),
      eq(workshopPrivateImageObjects.resourceKind, intent.resourceKind),
    ))
    .for('update');
  // Unlike an image, an equal resource may already back other entries.
  if (!object || object.state !== 'active' || object.quotaReleasedAt !== null) {
    throw new WorkshopImageError(
      'PRIVATE_IMAGE_NOT_AVAILABLE',
      'The entry-content resource is not referenceable',
    );
  }
  return Object.freeze({
    uploadIntentId: intent.uploadIntentId,
    type,
    source: {
      kind: 'draft_private' as const,
      privateObjectId: object.privateObjectId,
      blobId: object.blobId,
      byteLength: object.byteLength,
    },
  });
}

/**
 * Locks several uploads for one command in intent order, so concurrent
 * commands never wait on each other's intents crosswise, and returns them in
 * the requested order. Any refused upload refuses the whole command.
 */
export async function lockAttachableEntryContents(
  transaction: ReadTransaction,
  record: AttachableEntryContentRecord & Readonly<{ uploadIntentIds: readonly string[] }>,
): Promise<readonly AttachableEntryContent[]> {
  if (new Set(record.uploadIntentIds).size !== record.uploadIntentIds.length) {
    throw new WorkshopImageError(
      'UPLOAD_INTENT_STATE_CONFLICT',
      'One entry-content upload cannot be attached twice',
    );
  }
  const locked = new Map<string, AttachableEntryContent>();
  for (const uploadIntentId of [...record.uploadIntentIds].sort()) {
    locked.set(uploadIntentId, await lockAttachableEntryContent(transaction, { ...record, uploadIntentId }));
  }
  return record.uploadIntentIds.map((uploadIntentId) => locked.get(uploadIntentId)!);
}

/**
 * Settles attached intents after the Draft write, keyed by the command's
 * fingerprint so a retried command replays. Throws (rolling back the Draft
 * write) when an intent expired before the commit.
 */
export async function markEntryContentsAttached(
  transaction: WorkshopDatabaseTransaction,
  record: Readonly<{
    attachments: readonly Readonly<{ uploadIntentId: string; entryId: string }>[];
    attachmentFingerprint: string;
    draftRevision: number;
    attachedAt: Date;
  }>,
): Promise<void> {
  for (const { uploadIntentId, entryId } of record.attachments) {
    const [attached] = await transaction.update(workshopImageUploadIntents).set({
      state: 'attached',
      attachmentFingerprint: record.attachmentFingerprint,
      attachedEntryId: entryUuid(entryId),
      attachedDraftRevision: record.draftRevision,
      attachedAt: record.attachedAt,
      updatedAt: record.attachedAt,
    }).where(and(
      eq(workshopImageUploadIntents.uploadIntentId, uploadIntentId),
      eq(workshopImageUploadIntents.state, 'ready'),
      sql`${workshopImageUploadIntents.uploadDeadlineAt} > clock_timestamp()`,
    )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
    if (!attached) throw markExpectedRejection(new WorkshopImageError(
      'UPLOAD_INTENT_EXPIRED',
      'The entry-content upload expired before the attachment committed',
    ));
  }
}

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
export async function readEntryContentAttachmentReplay(
  transaction: ReadTransaction,
  record: IntentOwner & Readonly<{
    draftId: string;
    uploadIntentIds: readonly string[];
    /** Single attachment only replays intents of the authorized package and Draft. */
    packageRecordId?: string;
    attachmentFingerprint: string;
  }>,
): Promise<EntryContentAttachmentReplay> {
  if (record.uploadIntentIds.length === 0) return { kind: 'none' };
  const rows = await transaction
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
      inArray(workshopImageUploadIntents.uploadIntentId, [...record.uploadIntentIds]),
      inArray(workshopImageUploadIntents.resourceKind, WORKSHOP_STORED_ENTRY_RESOURCE_KINDS),
      eq(workshopImageUploadIntents.ownerProfileId, record.ownerProfileId),
      eq(workshopImageUploadIntents.environment, record.environment),
      record.packageRecordId === undefined ? undefined : and(
        eq(workshopImageUploadIntents.packageRecordId, record.packageRecordId),
        eq(workshopImageUploadIntents.draftId, record.draftId),
      ),
    ));
  const byId = new Map(rows.map((row) => [row.uploadIntentId, row]));
  const attached = record.uploadIntentIds.map((uploadIntentId) => byId.get(uploadIntentId))
    .filter((row) => row?.state === 'attached');
  if (attached.length === 0) return { kind: 'none' };
  if (attached.length !== record.uploadIntentIds.length) return { kind: 'conflict' };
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
    entryIds.push(`entry_${row!.attachedEntryId}`);
  }
  return { kind: 'replay', revision: revision!, entryIds };
}
