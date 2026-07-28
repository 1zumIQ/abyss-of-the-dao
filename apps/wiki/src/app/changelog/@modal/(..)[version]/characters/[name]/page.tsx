import { notFound, redirect } from 'next/navigation';
import { ModalCharacterRouteView } from '@/modules/catalog/modal/character/ModalCharacterRouteView';
import {
  getAllModalCharacterRouteParams,
  resolveModalCharacterPage,
} from '@/modules/catalog/modal/server';

type ChangelogModalCharacterPageProps = {
  params: Promise<{
    version: string;
    name: string;
  }>;
};

export async function generateStaticParams() {
  return getAllModalCharacterRouteParams();
}

export default async function ChangelogModalCharacterPage({
  params,
}: ChangelogModalCharacterPageProps) {
  const resolution = await resolveModalCharacterPage(await params);
  if (resolution.kind === 'not-found') notFound();
  if (resolution.kind === 'redirect') redirect(resolution.href);
  return <ModalCharacterRouteView version={resolution.version} data={resolution.data} />;
}
