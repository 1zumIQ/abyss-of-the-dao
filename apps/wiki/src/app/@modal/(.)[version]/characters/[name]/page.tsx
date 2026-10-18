import { notFound, redirect } from 'next/navigation';
import { ModalCharacterRouteView } from '@/modules/catalog/modal/character/ModalCharacterRouteView';
import {
  getAllModalCharacterRouteParams,
  resolveModalCharacterPage,
  type ModalCharacterPageParams,
} from '@/modules/catalog/modal/server';

type ModalCharacterPageProps = {
  params: Promise<ModalCharacterPageParams>;
};

export async function generateStaticParams() {
  return getAllModalCharacterRouteParams();
}

export default async function ModalCharacterPage({ params }: ModalCharacterPageProps) {
  const resolution = await resolveModalCharacterPage(await params);
  if (resolution.kind === 'not-found') notFound();
  if (resolution.kind === 'redirect') redirect(resolution.href);
  return <ModalCharacterRouteView version={resolution.version} data={resolution.data} />;
}
