import { notFound, redirect } from 'next/navigation';
import { ModalCharacterRouteView } from '@/features/modal/character/ModalCharacterRouteView';
import { EmbedModalBridge } from '@daoyuan/modal/embed/ui/modal-bridge';
import { characterPath } from '@daoyuan/content/character/routes';
import { resolveEmbedModalPath } from '@/features/modal/embed/embed-modal-routes';
import { resolveModalCharacterAssetPage } from '@/features/modal/queries/asset-route';

type CharacterEmbedPageParams = {
  version: string;
  name: string;
};

type CharacterEmbedPageProps = {
  params: Promise<CharacterEmbedPageParams>;
};

// Characters render on demand; the embed version layout rejects unknown
// versions, and an unknown name is a stored 404.
export const dynamic = 'force-static';
// Catalog content: refreshed on catalog change, see "Page refresh" in
// docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const revalidate = 31_536_000;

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
