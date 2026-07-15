import { PUBLISHED_VERSION_KEYS } from '@/modules/catalog/versioning';
import ModalCharacterPage, { generateStaticParams as generateCharacterStaticParams } from '../../../../../../@modal/(.)[version]/characters/[name]/page';

type BackgroundModalCharacterPageParams = {
  version: string;
  modalVersion: string;
  name: string;
};

type BackgroundModalCharacterPageProps = {
  params: Promise<BackgroundModalCharacterPageParams>;
};

export async function generateStaticParams() {
  const characterParams = await generateCharacterStaticParams();

  return PUBLISHED_VERSION_KEYS.flatMap((backgroundVersion) => (
    characterParams.map(({ version: modalVersion, name }) => ({
      version: backgroundVersion,
      modalVersion,
      name,
    }))
  ));
}

export default function BackgroundModalCharacterPage({ params }: BackgroundModalCharacterPageProps) {
  return (
    <ModalCharacterPage
      params={params.then(({ modalVersion, name }) => ({
        version: modalVersion,
        name,
      }))}
    />
  );
}
