import { notFound } from 'next/navigation';
import { LoreModalShell } from '../../../../../../components/LoreModalShell';
import { normalizeVersionKey } from '@/modules/catalog/versioning';
import { getAllLoreEntryRouteParams } from '@/modules/catalog/lore/query';
import { getAllKnownLoreCharacterLinks, getLoreEntryRouteData } from '../../../../../../server/lore-data';

type ModalLorePageParams = {
  version: string;
  category: string;
  entry: string;
};

type ModalLorePageProps = {
  params: Promise<ModalLorePageParams>;
};

export async function generateStaticParams() {
  return getAllLoreEntryRouteParams();
}

export default async function ModalLorePage({ params }: ModalLorePageProps) {
  const { version: rawVersion, category: rawCategory, entry: rawEntry } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  const data = await getLoreEntryRouteData(version, rawCategory, rawEntry);
  if (!data) notFound();

  return (
    <LoreModalShell
      version={version}
      entry={data.entry}
      loreEntries={data.entries}
      characterLinks={await getAllKnownLoreCharacterLinks()}
      surface="default"
    />
  );
}
