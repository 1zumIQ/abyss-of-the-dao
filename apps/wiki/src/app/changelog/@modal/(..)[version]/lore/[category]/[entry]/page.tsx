import { notFound } from 'next/navigation';
import { getAllLoreEntryRouteParams } from '@/modules/catalog/lore/query';
import { ModalLoreRouteView } from '@/modules/catalog/modal/lore/ModalLoreRouteView';
import { resolveModalLorePage } from '@/modules/catalog/modal/server';

type ChangelogModalLorePageProps = {
  params: Promise<{
    version: string;
    category: string;
    entry: string;
  }>;
};

export async function generateStaticParams() {
  return getAllLoreEntryRouteParams();
}

export default async function ChangelogModalLorePage({
  params,
}: ChangelogModalLorePageProps) {
  const resolution = await resolveModalLorePage(await params);
  if (resolution.kind === 'not-found') notFound();
  return <ModalLoreRouteView version={resolution.version} data={resolution.data} />;
}
