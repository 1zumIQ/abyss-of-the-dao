import type { WorkshopLoreDirectory } from '@/features/lore/lore-source';
import { workshopLoreList } from '@/features/workshop-dataset/projection';
import { loadWorkshopListSearchSession, wikiWorkshopDatasets } from '@/platform/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export const dynamic = 'force-static';
// Catalog content: refreshed on catalog change, see "Page refresh" in
// docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const revalidate = 31_536_000;

// The Workshop Lore directory beside every Workshop Lore entry page, with the
// Workshop search session it searches; an empty directory without one for a
// catalog that publishes no Workshop Lore or search. Outside `/workshop*`,
// which the Workshop Worker owns.
export function GET(): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    // Unusable published bytes fail the handler; the Worker entry answers the 503.
    const [index, searchSession] = yield* Effect.all([
      portStep(() => wikiWorkshopDatasets.requireIndex('lore')),
      portStep(() => loadWorkshopListSearchSession('lore')),
    ], { concurrency: 'unbounded' });
    return Response.json({ ...workshopLoreList(index), searchSession } satisfies WorkshopLoreDirectory);
  }));
}
