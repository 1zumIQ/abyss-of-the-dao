import { notFound, redirect } from 'next/navigation';
import { EmbedModalBridge } from '../../../../../../components/EmbedModalBridge';
import { LoreModalShell } from '../../../../../../components/LoreModalShell';
import { normalizeVersionKey } from '@/modules/catalog/versioning';
import { isCanonicalLoreCategory, isCanonicalLoreEntrySlug, loreEntryPath } from '@/modules/catalog/lore/routes';
import { getAllLoreEntryRouteParams } from '@/modules/catalog/lore/query';
import { getAllKnownLoreCharacterLinks, getLoreEntryRouteData } from '../../../../../../server/lore-data';

type LoreEmbedPageParams = {
  version: string;
  category: string;
  entry: string;
};

type LoreEmbedPageProps = {
  params: Promise<LoreEmbedPageParams>;
};

export async function generateStaticParams() {
  return getAllLoreEntryRouteParams();
}

export default async function LoreEmbedPage({ params }: LoreEmbedPageProps) {
  const { version: rawVersion, category: rawCategory, entry: rawEntry } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  const data = await getLoreEntryRouteData(version, rawCategory, rawEntry);
  if (!data) notFound();

  const canonicalPath = loreEntryPath(version, data.entry);
  if (!isCanonicalLoreCategory(rawCategory, data.category) || !isCanonicalLoreEntrySlug(rawEntry, data.entry)) {
    redirect(`/embed${canonicalPath}` as `/embed/${string}`);
  }

  return (
    <EmbedModalBridge canonicalPath={canonicalPath}>
      <LoreModalShell
        version={version}
        entry={data.entry}
        loreEntries={data.entries}
        characterLinks={await getAllKnownLoreCharacterLinks()}
        surface="embed"
      />
    </EmbedModalBridge>
  );
}
