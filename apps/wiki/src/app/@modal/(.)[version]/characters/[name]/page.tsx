import { notFound, redirect } from 'next/navigation';
import { ModalCharacterRouteView } from '@/modules/catalog/modal/character/ModalCharacterRouteView';
import {
  getAllModalCharacterAssetParams,
  resolveModalCharacterAssetPage,
  type ModalCharacterAssetPageParams,
} from '@/modules/catalog/modal/server/asset-route';

type ModalCharacterPageProps = {
  params: Promise<ModalCharacterAssetPageParams>;
};

export async function generateStaticParams() {
  return getAllModalCharacterAssetParams();
}

export default async function ModalCharacterPage({ params }: ModalCharacterPageProps) {
  const routeParams = await params;
  const resolution = await resolveModalCharacterAssetPage(routeParams);
  if (resolution.kind === 'not-found') notFound();
  if (resolution.kind === 'redirect') redirect(resolution.href);
  return <ModalCharacterRouteView version={resolution.version} data={resolution.data} />;
}
