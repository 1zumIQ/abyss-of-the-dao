import { notFound, redirect } from 'next/navigation';
import { PUBLISHED_VERSION_KEYS } from '@/modules/catalog/versioning';
import { ModalCharacterRouteView } from '@/modules/catalog/modal/ui';
import {
  getAllModalCharacterRouteParams,
  resolveModalCharacterPage,
} from '@/modules/catalog/modal/server';

type BackgroundModalCharacterPageParams = {
  version: string;
  modalVersion: string;
  name: string;
};

type BackgroundModalCharacterPageProps = {
  params: Promise<BackgroundModalCharacterPageParams>;
};

export async function generateStaticParams() {
  const characterParams = await getAllModalCharacterRouteParams();

  return PUBLISHED_VERSION_KEYS.flatMap((backgroundVersion) => (
    characterParams.map(({ version: modalVersion, name }) => ({
      version: backgroundVersion,
      modalVersion,
      name,
    }))
  ));
}

export default async function BackgroundModalCharacterPage({ params }: BackgroundModalCharacterPageProps) {
  const { modalVersion, name } = await params;
  const resolution = await resolveModalCharacterPage({ version: modalVersion, name });
  if (resolution.kind === 'not-found') notFound();
  if (resolution.kind === 'redirect') redirect(resolution.href);
  return <ModalCharacterRouteView version={resolution.version} data={resolution.data} />;
}
