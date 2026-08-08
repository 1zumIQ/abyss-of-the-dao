import { notFound, redirect } from 'next/navigation';
import { EMBED_MODAL_ROUTE_ADAPTER, EmbedModalBridge } from '@/modules/catalog/modal/embed/client';
import { LoreModalShell } from '@/modules/catalog/modal/lore/LoreModalShell';
import { normalizeVersionKey } from '@daoyuan/catalog/versioning';
import { isCanonicalLoreCategory, isCanonicalLoreEntrySlug, loreEntryPath } from '@daoyuan/catalog/lore/routes';
import { getAllLoreEntryRouteParams } from '@/modules/catalog/lore/query';
import { getModalLoreRouteData } from '@/modules/catalog/modal/server';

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
  return getAllLoreEntryRouteParams();
}

export default async function LoreEmbedPage({ params }: LoreEmbedPageProps) {
  const { version: rawVersion, category: rawCategory, entry: rawEntry } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  const data = await getModalLoreRouteData(version, rawCategory, rawEntry);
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
        routeAdapter={EMBED_MODAL_ROUTE_ADAPTER}
      />
    </EmbedModalBridge>
  );
}
