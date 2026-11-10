import { notFound, redirect } from 'next/navigation';
import { ModalCharacterRouteView } from '@/features/modal/character/ModalCharacterRouteView';
import { resolveModalCharacterAssetPage, type ModalCharacterAssetPageParams } from '@/features/modal/queries/asset-route';
import { requirePublishedVersion } from '@/platform/catalog';

type GalleryModalCharacterPageProps = {
  params: Promise<ModalCharacterAssetPageParams>;
};

// The slot renders no Suspense boundary, so the page applies the version rule
// (and on published Datasets reads the request's catalog and manifest) first.
export default async function GalleryModalCharacterPage({ params }: GalleryModalCharacterPageProps) {
  const routeParams = await params;
  await requirePublishedVersion(routeParams.version);
  const resolution = await resolveModalCharacterAssetPage(routeParams);
  if (resolution.kind === 'not-found') notFound();
  if (resolution.kind === 'redirect') redirect(resolution.href);
  return <ModalCharacterRouteView version={resolution.version} data={resolution.data} />;
}
