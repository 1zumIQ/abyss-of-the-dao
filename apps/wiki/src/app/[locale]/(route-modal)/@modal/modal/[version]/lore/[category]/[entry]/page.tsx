import { notFound } from 'next/navigation';
import { ModalLoreRouteView } from '@/features/modal/lore/ModalLoreRouteView';
import { resolveModalLorePage } from '@/features/modal/queries/route-resolution';
import { requirePublishedVersion, wikiCatalog } from '@/platform/catalog';

type GalleryModalLorePageProps = {
  params: Promise<{
    version: string;
    category: string;
    entry: string;
  }>;
};

// The slot renders no Suspense boundary, so the page applies the version rule
// (and on published Datasets reads the request's catalog and manifest) first.
export default async function GalleryModalLorePage({ params }: GalleryModalLorePageProps) {
  const routeParams = await params;
  await requirePublishedVersion(routeParams.version);
  const resolution = await resolveModalLorePage(wikiCatalog, routeParams);
  if (resolution.kind === 'not-found') notFound();
  return <ModalLoreRouteView version={resolution.version} data={resolution.data} />;
}
