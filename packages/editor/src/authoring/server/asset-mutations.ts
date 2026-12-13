import 'server-only';

import {
  deletedDraftAssetSchemaV1,
  renamedDraftAssetSchemaV1,
  type DeleteDraftAssetCommandV1,
  type DeleteDraftCoverCommandV1,
  type DeletedDraftAsset,
  type RenameDraftAssetCommandV1,
  type RenamedDraftAsset,
} from '@daoyuan/editor/domain/asset-mutations';
import { WorkshopAuthoringError } from '@daoyuan/editor/domain/contracts';
import { isWorkshopEntityEntry } from '@daoyuan/domain/entry-content/facts';
import { ResourceReferenceRewriteError } from '@daoyuan/domain/resource-references/contracts';
import {
  rewriteDraftResourceReferences,
} from '@daoyuan/domain/resource-references/draft';
import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  runCommittedWorkshopMutation,
  type WorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { v7 as uuidV7 } from 'uuid';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, promiseFunction } from '@daoyuan/effect-kit/ports';

import {
  canReadCurrentDraft,
  CurrentDraftSourceIntegrityError,
  readCurrentDraftSource,
  type CurrentDraftSource,
} from './current-draft-source';
import {
  persistDraftAssetMutation,
  schedulePrivateImageGcHandoffs,
} from './drizzle-persistence';
import {
  unwrapWorkshopAuthoringPersistenceResult,
  type MutateDraftAssetRecord,
  type PreparedDraftAssetReferenceRewrite,
} from './persistence';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type DeletedDraftAssetMutation = Readonly<{
  response: DeletedDraftAsset;
  cleanupOutboxIds: readonly string[];
}>;

type DraftAssetCommand = Readonly<{
  data: Readonly<{ draftId: string; assetId: string; expectedRevision: number }>;
}>;

type DraftAssetMutationTarget = DraftAssetCommand['data'] & Readonly<{
  /** The renamed path, or null when the asset's references are removed. */
  toPath: string | null;
}>;

const loadDraftForAssetMutation = Effect.fn('editor.load-draft-for-asset-mutation')(function* (
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
  request: Request,
  draftId: string,
  environment: WorkshopEnvironment | undefined,
): Effect.fn.Return<CurrentDraftSource, unknown> {
  const readVisibleDraft = Effect.fn('editor.read-visible-draft')(function* (
    actor: WorkshopActor,
    transaction: WorkshopDatabaseTransaction,
  ): Effect.fn.Return<CurrentDraftSource, unknown> {
    requireWorkshopCapability(actor, 'edit_owned_mod');
    const source = yield* readCurrentDraftSource(transaction, draftId).pipe(
      Effect.catchDefect(Effect.fail),
      Effect.mapError((error) => error instanceof CurrentDraftSourceIntegrityError
        ? new WorkshopAuthoringError(
          'DRAFT_DATA_INVALID',
          'The persisted Workshop draft is invalid',
          { cause: error },
        )
        : error),
    );
    if (!source || !canReadCurrentDraft(actor, source)) {
      throw new WorkshopAuthoringError(
        'DRAFT_NOT_FOUND',
        'The requested Workshop draft does not exist',
      );
    }
    return source;
  });

  const outcome = yield* awaitPort(requestIdentity.withExistingActor(
    request,
    promiseFunction(readVisibleDraft),
    environment,
  ));
  if (outcome) return outcome.result;
  // Preserve mutation authentication semantics: no session is 401, while a verified identity
  // with no owning Draft rolls back lazy profile creation and resolves to DRAFT_NOT_FOUND.
  return yield* awaitPort(runCommittedWorkshopMutation(
    requestIdentity,
    request,
    promiseFunction(readVisibleDraft),
    environment,
  ));
});

function prepareAssetReferences(
  loaded: CurrentDraftSource,
  target: DraftAssetMutationTarget,
): PreparedDraftAssetReferenceRewrite {
  if (loaded.revision !== target.expectedRevision) {
    throw new WorkshopAuthoringError(
      'DRAFT_REVISION_CONFLICT',
      'The Workshop draft revision is stale',
    );
  }
  const asset = loaded.draft.assets[target.assetId];
  if (!asset) {
    throw new WorkshopAuthoringError('ASSET_NOT_FOUND', 'The Draft asset does not exist');
  }
  if (
    target.toPath !== null
    && Object.entries(loaded.draft.assets).some(
      ([candidateId, candidate]) => (
        candidateId !== target.assetId && candidate.path === target.toPath
      ),
    )
  ) {
    throw new WorkshopAuthoringError(
      'ASSET_PATH_CONFLICT',
      'The Draft asset path is already in use',
    );
  }
  if (target.toPath === asset.path) {
    return {
      sourcePath: asset.path,
      entryContents: Object.fromEntries(
        Object.entries(loaded.draft.entries).flatMap(([entryId, entry]) => (
          isWorkshopEntityEntry(entry) ? [[entryId, entry.content.worldbook.content]] : []
        )),
      ),
      readme: loaded.draft.readme,
      styles: loaded.draft.styles,
    };
  }
  try {
    const rewritten = rewriteDraftResourceReferences({
      entries: loaded.draft.entries,
      readme: loaded.draft.readme,
      styles: loaded.draft.styles,
      styleOrder: loaded.draft.ordering.styleOrder,
    }, {
      fromPath: asset.path,
      toPath: target.toPath,
    });
    return {
      sourcePath: asset.path,
      entryContents: rewritten.entryContents,
      readme: rewritten.readme,
      styles: rewritten.styles,
    };
  } catch (error) {
    if (error instanceof ResourceReferenceRewriteError) {
      throw new WorkshopAuthoringError(
        'ASSET_REFERENCE_PARSE_FAILED',
        'The Draft asset references could not be parsed safely',
        { cause: error },
      );
    }
    throw error;
  }
}

/**
 * Rewrites references from a pre-read of the visible Draft, then commits the mutation under the
 * mutation actor; persistence rechecks the revision and references under its locks.
 */
export function mutateWorkshopDraftAsset<Command extends DraftAssetCommand, Result>(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
  request: Request,
  command: Command,
  toPath: string | null,
  mutate: (
    actor: WorkshopActor,
    transaction: WorkshopDatabaseTransaction,
    command: Command,
    references: PreparedDraftAssetReferenceRewrite,
  ) => Promise<Result>,
  environment?: WorkshopEnvironment,
): Promise<Result> {
  return runPromise(Effect.gen(function* () {
    const loaded = yield* loadDraftForAssetMutation(
      requestIdentity,
      request,
      command.data.draftId,
      environment,
    );
    const references = prepareAssetReferences(loaded, { ...command.data, toPath });
    return yield* awaitPort(runCommittedWorkshopMutation(
      requestIdentity,
      request,
      (actor, transaction) => mutate(actor, transaction, command, references),
      environment,
    ));
  }));
}

const persistAssetMutation = Effect.fn('editor.persist-asset-mutation')(function* (
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: DeleteDraftAssetCommandV1 | DeleteDraftCoverCommandV1 | RenameDraftAssetCommandV1,
  references: PreparedDraftAssetReferenceRewrite,
  operation: MutateDraftAssetRecord['operation'],
) {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  return unwrapWorkshopAuthoringPersistenceResult((yield* persistDraftAssetMutation(transaction, {
    actor,
    draftId: command.data.draftId,
    assetId: command.data.assetId,
    expectedRevision: command.data.expectedRevision,
    references,
    operation,
  })));
});

export function renameWorkshopDraftAsset(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: RenameDraftAssetCommandV1,
  references: PreparedDraftAssetReferenceRewrite,
): Promise<RenamedDraftAsset> {
  return runPromise(Effect.gen(function* () {
    return renamedDraftAssetSchemaV1.parse((yield* persistAssetMutation(
      actor, transaction, command, references, { kind: 'rename', path: command.data.path },
    )));
  }));
}

const deleteAssetReferences = Effect.fn('editor.delete-asset-references')(function* (
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: DeleteDraftAssetCommandV1 | DeleteDraftCoverCommandV1,
  references: PreparedDraftAssetReferenceRewrite,
  operation: Readonly<{ kind: 'delete' | 'delete_cover' }>,
  generateId: () => string,
): Effect.fn.Return<DeletedDraftAssetMutation, unknown> {
  const result = yield* persistAssetMutation(actor, transaction, command, references, operation);
  return Object.freeze({
    response: deletedDraftAssetSchemaV1.parse(result),
    cleanupOutboxIds: (yield* schedulePrivateImageGcHandoffs(
      transaction,
      result.gcHandoffs,
      generateId,
    )),
  });
});

/** Cleanup outboxes in the result are deferred by the caller only after the transaction commits. */
export function deleteWorkshopDraftAsset(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: DeleteDraftAssetCommandV1,
  references: PreparedDraftAssetReferenceRewrite,
  generateId: () => string = uuidV7,
): Promise<DeletedDraftAssetMutation> {
  return runPromise(deleteAssetReferences(
    actor, transaction, command, references, { kind: 'delete' }, generateId,
  ));
}

/** Cleanup outboxes in the result are deferred by the caller only after the transaction commits. */
export function deleteWorkshopDraftCover(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: DeleteDraftCoverCommandV1,
  references: PreparedDraftAssetReferenceRewrite,
  generateId: () => string = uuidV7,
): Promise<DeletedDraftAssetMutation> {
  return runPromise(deleteAssetReferences(
    actor, transaction, command, references, { kind: 'delete_cover' }, generateId,
  ));
}
