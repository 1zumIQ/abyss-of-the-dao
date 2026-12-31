import 'server-only';

import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } from '@daoyuan/domain/entry-content';
import { isWorkshopEntityEntry, isWorkshopReplacementEntry } from '@daoyuan/domain/entry-content/facts';
import { materializeWorkshopEntries } from '@daoyuan/domain/submission/materialize';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { runPromise } from '@daoyuan/effect-kit/run';
import { analyzeResourceReferences } from '@daoyuan/rules/submission/resource-analysis';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import * as Effect from 'effect/Effect';

import type { WorkshopAuthoringAssetReferences } from '@daoyuan/editor/authoring/domain';
import { workshopDraftLocatorSchema, type WorkshopDraftLocator } from '@daoyuan/editor/domain/contracts';

import { canReadCurrentDraft, readCurrentDraftSource } from './current-draft-source';
import type { DraftEntryResolver } from './section-read-query';
import type { WorkshopDraftSectionRead } from './section-reads';

/**
 * Finds where a Draft uses its images, with the analysis that validation runs.
 * The edits of the replacements that can add images are read after the transaction.
 */
function readDraftAssetReferences(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  { draftId }: WorkshopDraftLocator,
  resolve: DraftEntryResolver,
): Promise<(() => Promise<WorkshopAuthoringAssetReferences>) | null> {
  return runPromise(Effect.gen(function* () {
    const source = yield* readCurrentDraftSource(transaction, draftId);
    if (!source || !canReadCurrentDraft(actor, source)) return null;
    const { draft, revision, packageRecordId } = source;
    const replacements = Object.fromEntries(Object.entries(draft.entries).filter(([, entry]) => (
      isWorkshopReplacementEntry(entry) && isWorkshopEntityEntry(entry)
    )));
    return () => runPromise(Effect.gen(function* () {
      const edited = yield* materializeWorkshopEntries(
        replacements, CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, resolve(packageRecordId), (_, entry) => entry,
      );
      const { references, complete } = analyzeResourceReferences({ ...draft, entries: { ...draft.entries, ...edited } });
      return {
        draftId,
        revision,
        complete,
        references: Object.fromEntries([...references].map(([assetId, locators]) => [assetId, [...locators]])),
      };
    }));
  }));
}

/** Kept apart from the other section reads: only this one loads the resource analysis. */
export const workshopDraftAssetReferencesRead = {
  parametersSchema: workshopDraftLocatorSchema,
  operation: 'get_asset_references',
  read: readDraftAssetReferences,
  section: 'image references',
} as const satisfies WorkshopDraftSectionRead<WorkshopDraftLocator, WorkshopAuthoringAssetReferences>;
