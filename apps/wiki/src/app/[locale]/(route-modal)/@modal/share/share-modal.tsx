import { CharacterModalShell, MissingCharacterModalShell } from '@/features/modal/character/CharacterModalShell';
import { getModalCharacterRouteData } from '@/features/modal/queries/character-projection';
import type { ShareLandingResult } from '@/platform/sharing/landing';
import { ShareLandingInteractionInitializer } from '@/features/modal/share-landing/ShareLandingInteractionInitializer';
import { wikiCatalog } from '@/platform/catalog';

export async function ShareLandingModal({ result }: { result: ShareLandingResult }) {
  if (result.kind !== 'ready') return null;

  const routeData = await getModalCharacterRouteData(wikiCatalog, result.version, result.character.name);
  if (!routeData) return null;

  const characterSequenceEntries = routeData.kind === 'found'
    ? routeData.charactersForNavigation.map((item) => ({
      version: result.version,
      name: item.name,
    }))
    : [];
  const interactionState = {
    closeToPath: result.modalClosePath,
    characterSequenceVersion: result.version,
    characterSequenceEntries,
    shareLanding: result.shareLanding,
  };

  return (
    <ShareLandingInteractionInitializer state={interactionState}>
      {routeData.kind === 'missing-in-version' ? (
        <MissingCharacterModalShell
          name={routeData.canonicalName}
          version={result.version}
          availableVersions={routeData.versionsWithCharacter}
          aliases={routeData.aliases}
          surface="default"
        />
      ) : (
        <CharacterModalShell
          entry={{ kind: 'builtin', version: result.version, character: routeData.character }}
          linkableCharacters={routeData.charactersForNavigation}
          loreEntriesForLinks={routeData.loreEntriesForLinks}
          availableVersions={routeData.versionsWithCharacter}
          surface="default"
        />
      )}
    </ShareLandingInteractionInitializer>
  );
}
