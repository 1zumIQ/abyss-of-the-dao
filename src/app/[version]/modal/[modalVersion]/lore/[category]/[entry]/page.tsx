import { ModalBackgroundGallery } from '../../../../ModalBackgroundGallery';

type ModalBackgroundLorePageParams = {
  version: string;
};

export default async function ModalBackgroundLorePage({
  params,
}: {
  params: Promise<ModalBackgroundLorePageParams>;
}) {
  const { version } = await params;
  return <ModalBackgroundGallery rawVersion={version} />;
}
