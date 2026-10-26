import { notFound } from 'next/navigation';
import { ModalLoreRouteView } from '@/features/modal/lore/ModalLoreRouteView';
import { resolveModalLorePage } from '@/features/modal/queries/route-resolution';
import { wikiCatalog } from '@/platform/catalog';

type ModalLorePageParams = {
  version: string;
  category: string;
  entry: string;
};

type ModalLorePageProps = {
  params: Promise<ModalLorePageParams>;
};

export async function generateStaticParams() {
  return wikiCatalog.getAllLoreEntryRouteParams();
}

export default async function ModalLorePage({ params }: ModalLorePageProps) {
  const resolution = await resolveModalLorePage(wikiCatalog, await params);
  if (resolution.kind === 'not-found') notFound();
  return <ModalLoreRouteView version={resolution.version} data={resolution.data} />;
}
