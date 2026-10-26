import { notFound, redirect } from 'next/navigation';
import { ModalCharacterRouteView } from '@daoyuan/catalog-modal/views/character/ModalCharacterRouteView';
import {
  getAllModalCharacterAssetParams,
  resolveModalCharacterAssetPage,
  type ModalCharacterAssetPageParams,
} from '@daoyuan/catalog-modal/server/asset-route';

type GalleryModalCharacterPageProps = {
  params: Promise<ModalCharacterAssetPageParams>;
};

export async function generateStaticParams() {
  return getAllModalCharacterAssetParams();
}

export default async function GalleryModalCharacterPage({ params }: GalleryModalCharacterPageProps) {
  const routeParams = await params;
  const resolution = await resolveModalCharacterAssetPage(routeParams);
  if (resolution.kind === 'not-found') notFound();
  if (resolution.kind === 'redirect') redirect(resolution.href);
  return <ModalCharacterRouteView version={resolution.version} data={resolution.data} />;
}
