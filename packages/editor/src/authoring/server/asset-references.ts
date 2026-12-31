import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { runPromise } from '@daoyuan/effect-kit/run';
import { analyzeResourceReferences } from '@daoyuan/rules/submission/resource-analysis';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import * as Effect from 'effect/Effect';

import type { WorkshopAuthoringAssetReferences } from '@daoyuan/editor/authoring/domain';
import { workshopDraftLocatorSchema, type WorkshopDraftLocator } from '@daoyuan/editor/domain/contracts';

import { canReadCurrentDraft, readCurrentDraftSource } from './current-draft-source';
import { entityReplacements, readReplacementEdits } from './entity-replacements';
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
    const { draft, revision } = source;
    return () => runPromise(Effect.gen(function* () {
      const edited = yield* readReplacementEdits(source, entityReplacements(draft), resolve);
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
