import { notFound } from 'next/navigation';
import { PUBLISHED_VERSION_KEYS } from '@/modules/catalog/versioning';
import { getAllLoreEntryRouteParams } from '@/modules/catalog/lore/query';
import { resolveModalLorePage } from '@/modules/catalog/modal/server';
import { ModalLoreRouteView } from '@/modules/catalog/modal/ui';

type BackgroundModalLorePageParams = {
  version: string;
  modalVersion: string;
  category: string;
  entry: string;
};

type BackgroundModalLorePageProps = {
  params: Promise<BackgroundModalLorePageParams>;
};

export async function generateStaticParams() {
  const loreParams = await getAllLoreEntryRouteParams();

  return PUBLISHED_VERSION_KEYS.flatMap((backgroundVersion) => (
    loreParams.map(({ version: modalVersion, category, entry }) => ({
      version: backgroundVersion,
      modalVersion,
      category,
      entry,
    }))
  ));
}

export default async function BackgroundModalLorePage({ params }: BackgroundModalLorePageProps) {
  const { modalVersion, category, entry } = await params;
  const resolution = await resolveModalLorePage({ version: modalVersion, category, entry });
  if (resolution.kind === 'not-found') notFound();
  return <ModalLoreRouteView version={resolution.version} data={resolution.data} />;
}
