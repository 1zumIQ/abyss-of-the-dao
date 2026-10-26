import { notFound, redirect } from 'next/navigation';
import { ModalCharacterRouteView } from '@daoyuan/catalog-modal/views/character/ModalCharacterRouteView';
import { EmbedModalBridge } from '@daoyuan/content/embed/ui/modal-bridge';
import { characterPath } from '@daoyuan/content/character/routes';
import { resolveEmbedModalPath } from '@daoyuan/catalog-modal/embed/routes';
import {
  getAllModalCharacterAssetParams,
  resolveModalCharacterAssetPage,
} from '@daoyuan/catalog-modal/server/asset-route';

type CharacterEmbedPageParams = {
  version: string;
  name: string;
};

type CharacterEmbedPageProps = {
  params: Promise<CharacterEmbedPageParams>;
};

export const dynamic = 'force-static';
export const revalidate = false;

export async function generateStaticParams() {
  return getAllModalCharacterAssetParams();
}

export default async function CharacterEmbedPage({ params }: CharacterEmbedPageProps) {
  const resolution = await resolveModalCharacterAssetPage(await params);
  if (resolution.kind === 'not-found') notFound();
  if (resolution.kind === 'redirect') {
    redirect(resolveEmbedModalPath(resolution.href));
  }
  const canonicalPath = characterPath(resolution.version, resolution.data.canonicalName);

  return (
    <EmbedModalBridge canonicalPath={canonicalPath}>
      <ModalCharacterRouteView
        version={resolution.version}
        data={resolution.data}
        surface="embed"
      />
    </EmbedModalBridge>
  );
}
