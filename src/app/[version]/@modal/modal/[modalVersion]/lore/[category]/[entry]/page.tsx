import { PUBLISHED_VERSION_KEYS } from '@/modules/catalog/versioning';
import ModalLorePage, { generateStaticParams as generateLoreStaticParams } from '../../../../../../../@modal/(.)[version]/lore/[category]/[entry]/page';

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
  const loreParams = await generateLoreStaticParams();

  return PUBLISHED_VERSION_KEYS.flatMap((backgroundVersion) => (
    loreParams.map(({ version: modalVersion, category, entry }) => ({
      version: backgroundVersion,
      modalVersion,
      category,
      entry,
    }))
  ));
}

export default function BackgroundModalLorePage({ params }: BackgroundModalLorePageProps) {
  return (
    <ModalLorePage
      params={params.then(({ modalVersion, category, entry }) => ({
        version: modalVersion,
        category,
        entry,
      }))}
    />
  );
}
