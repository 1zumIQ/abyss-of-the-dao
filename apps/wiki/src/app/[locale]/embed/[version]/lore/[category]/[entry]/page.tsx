import { notFound, redirect } from 'next/navigation';
import { EmbedModalBridge } from '@daoyuan/modal/embed/ui/modal-bridge';
import { LoreModalShell } from '@/features/modal/lore/LoreModalShell';
import { normalizeVersionKey } from '@daoyuan/content/versioning';
import { isCanonicalLoreCategory, isCanonicalLoreEntrySlug, loreEntryPath } from '@daoyuan/content/lore/routes';
import { getModalLoreRouteData } from '@/features/modal/queries/lore-projection';
import { notFoundOutsideRouteDomain, wikiCatalog } from '@/platform/catalog';
import { resolveLoreCategory } from '@/shared/catalog/lore-reads';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type LoreEmbedPageParams = {
  version: string;
  category: string;
  entry: string;
};

type LoreEmbedPageProps = {
  params: Promise<LoreEmbedPageParams>;
};

// Entries render on demand; the embed version layout rejects unknown
// versions, and an unknown entry is a stored 404.
export const dynamic = 'force-static';
// Catalog content: refreshed on catalog change, see "Page refresh" in
// docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const revalidate = 31_536_000;

export default function LoreEmbedPage({ params }: LoreEmbedPageProps) {
  return runPromise(Effect.gen(function* () {
    const { version: rawVersion, category: rawCategory, entry: rawEntry } = yield* portStep(() => params);
    const version = normalizeVersionKey(rawVersion);
    if (!version) notFound();
    if (!resolveLoreCategory(rawCategory)) notFoundOutsideRouteDomain();

    const data = yield* portStep(() => getModalLoreRouteData(wikiCatalog, version, rawCategory, rawEntry));
    if (!data) notFound();

    const canonicalPath = loreEntryPath(version, data.entry);
    if (!isCanonicalLoreCategory(rawCategory, data.entry.category) || !isCanonicalLoreEntrySlug(rawEntry, data.entry)) {
      redirect(`/embed${canonicalPath}` as `/embed/${string}`);
    }

    return (
      <EmbedModalBridge canonicalPath={canonicalPath}>
        <LoreModalShell
          source={{ kind: 'builtin', version, entry: data.entry }}
          loreEntries={data.loreEntries}
          characterLinks={data.characterLinks}
          surface="embed"
        />
      </EmbedModalBridge>
    );
  }));
}
