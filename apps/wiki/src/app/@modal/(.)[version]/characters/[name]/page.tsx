import { notFound, redirect } from 'next/navigation';
import { readTrustedModalRouteDescriptor } from '#wiki/provider/modal-descriptor-asset';
import { ModalCharacterRouteView } from '@/modules/catalog/modal/character/ModalCharacterRouteView';
import {
  getAllModalCharacterAssetParams,
  resolveModalCharacterAssetPage,
  type ModalCharacterPageParams,
} from '@/modules/catalog/modal/server';

type ModalCharacterPageProps = {
  params: Promise<ModalCharacterPageParams>;
};

export async function generateStaticParams() {
  return getAllModalCharacterAssetParams();
}

export default async function ModalCharacterPage({ params }: ModalCharacterPageProps) {
  const routeParams = await params;
  const descriptor = await readTrustedModalRouteDescriptor(routeParams);
  const resolution = await resolveModalCharacterAssetPage(
    routeParams,
    descriptor ?? undefined,
  );
  if (resolution.kind === 'not-found') notFound();
  if (resolution.kind === 'redirect') redirect(resolution.href);
  return <ModalCharacterRouteView version={resolution.version} data={resolution.data} />;
}
