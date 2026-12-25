import { notFound, redirect } from 'next/navigation';
import { EmbedModalBridge } from '@daoyuan/modal/embed/ui/modal-bridge';
import { resolveEmbedModalPath } from '@/features/modal/embed/embed-modal-routes';
import { LoreModalShell } from '@/features/modal/lore/LoreModalShell';
import { isCanonicalLoreCategory, isCanonicalLoreEntrySlug, loreEntryPath } from '@daoyuan/content/lore/routes';
import { resolveModalLorePage, type ModalLorePageParams } from '@/features/modal/queries/route-resolution';
import { notFoundOutsideRouteDomain, wikiCatalog } from '@/platform/catalog';
import { resolveLoreCategory } from '@/shared/catalog/lore-reads';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type LoreEmbedPageProps = {
  params: Promise<ModalLorePageParams>;
};

// Entries render on demand; the embed version layout rejects unknown
// versions, and an unknown entry is a stored 404.
export const dynamic = 'force-static';
// Catalog content: refreshed on catalog change, see "Page refresh" in
// docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const revalidate = 31_536_000;

export default function LoreEmbedPage({ params }: LoreEmbedPageProps) {
  return runPromise(Effect.gen(function* () {
    const routeParams = yield* portStep(() => params);
    if (!resolveLoreCategory(routeParams.category)) notFoundOutsideRouteDomain();
    const resolution = yield* portStep(() => resolveModalLorePage(wikiCatalog, routeParams));
    if (resolution.kind === 'not-found') notFound();

    const { version, data } = resolution;
    const canonicalPath = loreEntryPath(version, data.entry);
    if (
      !isCanonicalLoreCategory(routeParams.category, data.entry.category)
      || !isCanonicalLoreEntrySlug(routeParams.entry, data.entry)
    ) {
      redirect(resolveEmbedModalPath(canonicalPath));
    }

    return (
      <EmbedModalBridge canonicalPath={canonicalPath}>
        <LoreModalShell
          source={{ kind: 'builtin', version, entry: data.entry }}
          loreEntries={data.loreEntriesForLinks}
          characterLinks={data.characterLinks}
          surface="embed"
        />
      </EmbedModalBridge>
    );
  }));
}
