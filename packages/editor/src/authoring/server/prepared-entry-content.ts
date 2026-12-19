import 'server-only';

import {
  lockAttachableEntryContents,
  lockReusablePatch,
  markEntryContentsAttached,
  readEntryContentAttachmentReplay,
  type AttachableEntryContent,
} from '@daoyuan/assets/server/drizzle-entry-content-attachment';
import {
  effectivePrivateResourceOwner,
  mapAuthoringFailure,
  readAuthorizedDraftPackageScope,
} from '@daoyuan/assets/server/drizzle-persistence-primitives';
import type {
  AttachEntryContentRecord,
  PersistedAttachedEntryContent,
  WorkshopImagePersistenceResult,
} from '@daoyuan/assets/server/persistence';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { WorkshopImageError } from '@daoyuan/domain/assets';
import type { ReadonlyAuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import {
  attachCreatedResourceEntry,
  replaceResourceEntrySource,
} from '@daoyuan/editor/domain/entry-resource-mutations';
import { requireWorkshopCapability } from '@daoyuan/workshop-governance/identity/domain';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';

import { drizzleDraftAdmission } from './drizzle-draft-admission';
import { updateDraft, type DraftUpdateProfileRecorder } from './drizzle-draft-write';
import type { AuthoringDraftMutation } from './persistence';

type PreparedUploadUpdate = Parameters<typeof updateDraft>[1] & Readonly<{
  environment: AttachEntryContentRecord['environment'];
  uploadIntentIds: readonly string[];
  attachmentFingerprint: string;
  attachedAt: Date;
  scriptAuthoringEnabled: boolean;
  patchResource?: Parameters<typeof lockAttachableEntryContents>[1]['patchResource'];
}>;

/** One Draft CAS for ready uploads; settle intents only after an actual Draft write. */
export const applyPreparedEntryContentUploads = Effect.fn('editor.apply-prepared-entry-content-uploads')(function* <Result, Replay>(
  transaction: WorkshopDatabaseTransaction,
  record: PreparedUploadUpdate,
  readReplay: (afterFailedWrite: boolean) => Effect.Effect<Replay | null, unknown>,
  propose: (
    draft: ReadonlyAuthoringDraftData,
    uploads: readonly Omit<AttachableEntryContent, 'uploadIntentId'>[],
  ) => AuthoringDraftMutation<Result> & Pick<Parameters<typeof markEntryContentsAttached>[1], 'attachments'>,
  profile?: DraftUpdateProfileRecorder,
) {
  const replay = yield* readReplay(false);
  if (replay !== null) return { kind: 'replay', value: replay } as const;

  const mutation = yield* updateDraft<Result>(transaction, record, ({
    transaction: readTransaction,
    lockedDraft,
  }) => Effect.gen(function* () {
    const scope = {
      ...record,
      ownerProfileId: effectivePrivateResourceOwner(record.actor, lockedDraft),
      packageRecordId: lockedDraft.packageRecordId,
    };
    const uploads = record.patchResource?.uploadIntentId === null
      ? [yield* lockReusablePatch(readTransaction, scope, record.patchResource)]
      : yield* lockAttachableEntryContents(readTransaction, scope);
    const { attachments, ...proposal } = propose(lockedDraft.draft, uploads);
    return {
      ...proposal,
      afterWrite: ({ transaction: writeTransaction, savedDraft }) => markEntryContentsAttached(
        writeTransaction,
        {
          attachments,
          attachmentFingerprint: record.attachmentFingerprint,
          draftRevision: savedDraft.revision,
          attachedAt: record.attachedAt,
        },
      ),
    };
  }), profile);
  if (!mutation.ok) {
    // A concurrent copy may have committed while this command waited for the Draft.
    const committed = yield* readReplay(true);
    if (committed !== null) return { kind: 'replay', value: committed } as const;
  }
  return { kind: 'mutation', value: mutation } as const;
});

type SingleAttachmentResult = WorkshopImagePersistenceResult<PersistedAttachedEntryContent>;

export function attachWorkshopDraftEntryContent(
  transaction: WorkshopDatabaseTransaction,
  record: AttachEntryContentRecord,
): Promise<SingleAttachmentResult> {
  return runPromise(Effect.gen(function* () {
    requireWorkshopCapability(record.actor, 'edit_owned_mod');
    const scope = yield* readAuthorizedDraftPackageScope(
      transaction,
      drizzleDraftAdmission,
      record.actor,
      record.draftId,
    );
    const uploadIntentIds = [record.uploadIntentId];
    const attachmentFingerprint = record.mutationFingerprint;
    const outcome = yield* applyPreparedEntryContentUploads(transaction, {
      ...record,
      uploadIntentIds,
      attachmentFingerprint,
      requiredPrivateUsageProfileIds: scope?.packageType === 'dlc' ? [record.actor.profileId] : [],
    }, (afterFailedWrite): Effect.Effect<SingleAttachmentResult | null, unknown> => Effect.gen(function* () {
      const replayScope = afterFailedWrite
        ? (yield* readAuthorizedDraftPackageScope(transaction, drizzleDraftAdmission, record.actor, record.draftId))
        : scope;
      if (!replayScope) return null;
      const replay = yield* readEntryContentAttachmentReplay(transaction, {
        ownerProfileId: effectivePrivateResourceOwner(record.actor, replayScope),
        environment: record.environment,
        draftId: record.draftId,
        packageRecordId: replayScope.packageRecordId,
        uploadIntentIds,
        attachmentFingerprint,
      });
      if (replay.kind === 'none') return null;
      if (replay.kind === 'conflict') return { ok: false, code: 'UPLOAD_INTENT_STATE_CONFLICT' };
      // The single-attach contract returns its recorded result even after later edits.
      return { ok: true, value: {
        draftId: record.draftId,
        entryId: replay.entryIds[0]!,
        revision: replay.revision,
        status: 'attached',
      } };
    }), (currentDraft, [upload]) => {
      const { operation } = record;
      const { type, source } = upload!;
      let draft: ReadonlyAuthoringDraftData;
      let entryId: string;
      if (operation.kind === 'create') {
        const created = attachCreatedResourceEntry(currentDraft, {
          type,
          metadata: operation.metadata,
          source,
        }, { entryId: () => operation.entryId, regexId: () => operation.regexId });
        ({ draft, entryId } = created);
      } else {
        entryId = operation.entryId;
        const current = currentDraft.entries[entryId];
        if (!current) throw new WorkshopImageError('ENTRY_NOT_FOUND', 'The Draft entry does not exist');
        if (current.operation !== 'add' || current.type !== type) throw new WorkshopImageError(
          'ENTRY_CONTENT_KIND_MISMATCH',
          'A replacement resource must have the entry kind',
        );
        // The same resource leaves the Draft unchanged, inherited source included.
        draft = 'source' in current && current.source.privateObjectId === source.privateObjectId
          ? currentDraft
          : replaceResourceEntrySource(currentDraft, entryId, { type, source });
      }
      const created = operation.kind === 'create';
      return {
        draft,
        changedSlices: [
          { kind: 'entry', itemKey: entryId },
          ...(created ? [{ kind: 'ordering' as const, itemKey: '' as const }] : []),
        ],
        identityDelta: {
          createdEntryIds: created ? [entryId] : [],
          deletedEntryIds: [],
          createdAssetIds: [],
          deletedAssetIds: [],
        },
        result: entryId,
        attachments: [{ uploadIntentId: record.uploadIntentId, entryId }],
      };
    });

    if (outcome.kind === 'replay') return outcome.value;
    if (!outcome.value.ok) return mapAuthoringFailure(outcome.value.code);
    const { savedDraft, result: entryId } = outcome.value.value;
    return { ok: true, value: {
      draftId: record.draftId,
      entryId,
      revision: savedDraft.revision,
      status: savedDraft.changed === false ? 'unchanged' : 'attached',
    } };
  }));
}
