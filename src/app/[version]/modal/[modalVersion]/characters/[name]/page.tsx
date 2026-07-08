import { ModalBackgroundGallery } from '../../../ModalBackgroundGallery';

type ModalBackgroundCharacterPageParams = {
  version: string;
};

export default async function ModalBackgroundCharacterPage({
  params,
}: {
  params: Promise<ModalBackgroundCharacterPageParams>;
}) {
  const { version } = await params;
  return <ModalBackgroundGallery rawVersion={version} />;
}
