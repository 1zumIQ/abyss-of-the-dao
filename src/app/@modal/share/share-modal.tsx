import { CharacterModalShell, MissingCharacterModalShell } from '../../../components/CharacterModalShell';
import { getModalCharacterRouteData } from '../../../server/character-data';
import type { ReadyShareLanding } from '@/modules/catalog/sharing/server';
import { ShareLandingInteractionInitializer } from '../../share/share-landing-interaction';

export async function ShareLandingModal({ result }: { result: ReadyShareLanding }) {
  const routeData = await getModalCharacterRouteData(result.version, result.character.name);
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

  if (routeData.kind === 'missing-in-version') {
    return (
      <>
        <ShareLandingInteractionInitializer state={interactionState} />
        <MissingCharacterModalShell
          name={routeData.canonicalName}
          version={result.version}
          availableVersions={routeData.versionsWithCharacter}
          surface="default"
        />
      </>
    );
  }

  return (
    <>
      <ShareLandingInteractionInitializer state={interactionState} />
      <CharacterModalShell
        character={routeData.character}
        version={result.version}
        linkableCharacters={routeData.charactersForNavigation}
        loreEntriesForLinks={routeData.loreEntriesForLinks}
        availableVersions={routeData.versionsWithCharacter}
        initialImageSize={routeData.character.imageSize}
        surface="default"
      />
    </>
  );
}
