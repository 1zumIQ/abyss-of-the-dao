import { wikiEntryKindSchema } from '@daoyuan/content/wiki-dataset/identity';
import { workshopEntryView } from '@/features/workshop-dataset/projection';
import { notFoundOutsideRouteDomain, wikiWorkshopDatasets } from '@/platform/catalog';
import type { WorkshopEntryEdition } from '@/shared/workshop/workshop-entry';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export const dynamic = 'force-static';
// Catalog content: refreshed on catalog change, see "Page refresh" in
// docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const revalidate = 31_536_000;

type WorkshopEntryEditionRouteContext = Readonly<{
  params: Promise<{ kind: string; entryId: string; version: string }>;
}>;

// A Workshop entry as an earlier release of its package had it: the document
// the catalog lists as the entry's edition of that release, with the entries
// it cites. Outside `/workshop*`, which the Workshop Worker owns.
export function GET(
  _request: Request,
  context: WorkshopEntryEditionRouteContext,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const { kind, entryId, version } = yield* portStep(() => context.params);
    const entryKind = wikiEntryKindSchema.safeParse(kind);
    if (!entryKind.success) notFoundOutsideRouteDomain();
    // Unusable published bytes fail the handler; the Worker entry answers the 503.
    const { document, citations } = workshopEntryView(
      (yield* portStep(() => wikiWorkshopDatasets.requireEntryEdition(entryId, entryKind.data, version))),
    );
    return Response.json({ document, ...(citations === undefined ? {} : { citations }) } satisfies WorkshopEntryEdition);
  }));
}
