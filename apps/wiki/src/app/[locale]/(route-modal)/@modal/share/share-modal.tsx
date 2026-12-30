import { BuiltinCharacterModal, CharacterEntryModal } from '@/features/modal/character/CharacterEntryModal';
import { LoreEntryModal } from '@/features/modal/lore/LoreEntryModal';
import { getModalCharacterRouteData } from '@/features/modal/queries/character-projection';
import type { ShareLandingResult } from '@/platform/sharing/landing';
import { ShareLandingInteractionInitializer } from '@/features/modal/share-landing/ShareLandingInteractionInitializer';
import { workshopEntryView } from '@/features/workshop-dataset/projection';
import { wikiCatalog } from '@/platform/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export function ShareLandingModal({ result }: { result: ShareLandingResult }) {
  return runPromise(Effect.gen(function* () {
    if (result.kind === 'entry') {
      const { modalClosePath: closeToPath, shareLanding, entry } = result;
      const view = workshopEntryView(entry);
      const { document } = view;
      return (
        <ShareLandingInteractionInitializer state={{ closeToPath, characterSequenceEntries: [], shareLanding }}>
          {document.kind === 'character'
            ? <CharacterEntryModal entry={{ kind: 'workshop', workshop: { ...view, document } }} surface="default" share={shareLanding} />
            : <LoreEntryModal source={{ kind: 'workshop', workshop: { ...view, document } }} surface="default" share={shareLanding} />}
        </ShareLandingInteractionInitializer>
      );
    }
    if (result.kind !== 'ready') return null;
    const { name, version } = result.shareLanding;

    const routeData = yield* portStep(() => getModalCharacterRouteData(wikiCatalog, version, name));
    if (!routeData) return null;

    const characterSequenceEntries = routeData.kind === 'found'
      ? routeData.charactersForNavigation.map((item) => ({
        version,
        name: item.name,
      }))
      : [];
    const interactionState = {
      closeToPath: result.modalClosePath,
      characterSequenceVersion: version,
      characterSequenceEntries,
      shareLanding: result.shareLanding,
    };

    return (
      <ShareLandingInteractionInitializer state={interactionState}>
        <BuiltinCharacterModal data={routeData} surface="default" share={result.shareLanding} />
      </ShareLandingInteractionInitializer>
    );
  }));
}
