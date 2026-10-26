import { notFound, redirect } from 'next/navigation';
import { EmbedModalBridge } from '@daoyuan/content/embed/ui/modal-bridge';
import { LoreModalShell } from '@daoyuan/catalog-modal/views/lore/LoreModalShell';
import { normalizeVersionKey } from '@daoyuan/content/versioning';
import { isCanonicalLoreCategory, isCanonicalLoreEntrySlug, loreEntryPath } from '@daoyuan/content/lore/routes';
import { getModalLoreRouteData } from '@daoyuan/catalog-modal/server';
import { wikiCatalog } from '@/platform/catalog';

type LoreEmbedPageParams = {
  version: string;
  category: string;
  entry: string;
};

type LoreEmbedPageProps = {
  params: Promise<LoreEmbedPageParams>;
};

export const dynamic = 'force-static';
export const revalidate = false;

export async function generateStaticParams() {
  return wikiCatalog.getAllLoreEntryRouteParams();
}

export default async function LoreEmbedPage({ params }: LoreEmbedPageProps) {
  const { version: rawVersion, category: rawCategory, entry: rawEntry } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  const data = await getModalLoreRouteData(wikiCatalog, version, rawCategory, rawEntry);
  if (!data) notFound();

  const canonicalPath = loreEntryPath(version, data.entry);
  if (!isCanonicalLoreCategory(rawCategory, data.entry.category) || !isCanonicalLoreEntrySlug(rawEntry, data.entry)) {
    redirect(`/embed${canonicalPath}` as `/embed/${string}`);
  }

  return (
    <EmbedModalBridge canonicalPath={canonicalPath}>
      <LoreModalShell
        version={version}
        entry={data.entry}
        loreEntries={data.loreEntries}
        characterLinks={data.characterLinks}
        surface="embed"
      />
    </EmbedModalBridge>
  );
}
