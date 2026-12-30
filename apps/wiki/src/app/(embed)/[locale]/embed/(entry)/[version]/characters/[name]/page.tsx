import { notFound, redirect } from 'next/navigation';
import { BuiltinCharacterModal } from '@/features/modal/character/CharacterEntryModal';
import { EmbedModalBridge } from '@daoyuan/modal/embed/ui/modal-bridge';
import { characterPath } from '@daoyuan/content/character/routes';
import { resolveEmbedModalPath } from '@/features/modal/embed/embed-modal-routes';
import { modalCharacterName } from '@/features/modal/queries/character-projection';
import { resolveModalCharacterPage, type ModalCharacterPageParams } from '@/features/modal/queries/route-resolution';
import { wikiCatalog } from '@/platform/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type CharacterEmbedPageProps = {
  params: Promise<ModalCharacterPageParams>;
};

// Characters render on demand; the embed version layout rejects unknown
// versions, and an unknown name is a stored 404.
export const dynamic = 'force-static';
// Catalog content: refreshed on catalog change, see "Page refresh" in
// docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const revalidate = 31_536_000;

export default function CharacterEmbedPage({ params }: CharacterEmbedPageProps) {
  return runPromise(Effect.gen(function* () {
    const routeParams = yield* portStep(() => params);
    const resolution = yield* portStep(() => resolveModalCharacterPage(wikiCatalog, routeParams));
    if (resolution.kind === 'not-found') notFound();
    if (resolution.kind === 'redirect') {
      redirect(resolveEmbedModalPath(resolution.href));
    }
    const { data } = resolution;
    const canonicalPath = characterPath(data.version, modalCharacterName(data));

    return (
      <EmbedModalBridge canonicalPath={canonicalPath}>
        <BuiltinCharacterModal data={data} surface="embed" />
      </EmbedModalBridge>
    );
  }));
}
