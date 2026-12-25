import { WorkshopCharacterModalContent } from '@/app/composition/workshop-character-route';
import { WorkshopLoreEntryModalContent } from '@/app/composition/workshop-lore-entry-route';
import { CharacterModalShell, MissingCharacterModalShell } from '@/features/modal/character/CharacterModalShell';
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
            ? <WorkshopCharacterModalContent workshop={{ ...view, document }} surface="default" />
            : <WorkshopLoreEntryModalContent workshop={{ ...view, document }} surface="default" />}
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
        {routeData.kind === 'missing-in-version' ? (
          <MissingCharacterModalShell
            name={routeData.canonicalName}
            version={version}
            availableVersions={routeData.versionsWithCharacter}
            aliases={routeData.aliases}
            surface="default"
          />
        ) : (
          <CharacterModalShell
            entry={{ kind: 'builtin', version, character: routeData.character }}
            linkableCharacters={routeData.charactersForNavigation}
            loreEntriesForLinks={routeData.loreEntriesForLinks}
            availableVersions={routeData.versionsWithCharacter}
            surface="default"
          />
        )}
      </ShareLandingInteractionInitializer>
    );
  }));
}
