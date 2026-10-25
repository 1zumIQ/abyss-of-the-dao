import { notFound } from 'next/navigation';
import { ModalLoreRouteView } from '@/modules/catalog/modal/lore/ModalLoreRouteView';
import { resolveModalLorePage } from '@/modules/catalog/modal/server';
import { wikiCatalog } from '@/platform/catalog';

type GalleryModalLorePageProps = {
  params: Promise<{
    version: string;
    category: string;
    entry: string;
  }>;
};

export async function generateStaticParams() {
  return wikiCatalog.getAllLoreEntryRouteParams();
}

export default async function GalleryModalLorePage({ params }: GalleryModalLorePageProps) {
  const resolution = await resolveModalLorePage(await params);
  if (resolution.kind === 'not-found') notFound();
  return <ModalLoreRouteView version={resolution.version} data={resolution.data} />;
}
