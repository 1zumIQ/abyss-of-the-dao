import { CharacterModalShell, MissingCharacterModalShell } from '../../../components/CharacterModalShell';
import { getModalCharacterRouteData, getVersionDataset } from '../../../server/character-data';
import type { ReadyShareLanding } from '../../../server/share-landing';

export async function ShareLandingModal({ result }: { result: ReadyShareLanding }) {
  const routeData = await getModalCharacterRouteData(result.version, result.character.name);
  if (!routeData) return null;

  if (routeData.kind === 'missing-in-version') {
    return (
      <MissingCharacterModalShell
        name={routeData.canonicalName}
        version={result.version}
        availableVersions={routeData.versionsWithCharacter}
        closeToPath={result.modalClosePath}
      />
    );
  }

  const dataset = await getVersionDataset(result.version);

  return (
    <CharacterModalShell
      character={routeData.character}
      version={result.version}
      navigationVersion={result.version}
      navigationCharacters={dataset.characters}
      shareLanding={result.shareLanding}
      availableVersions={routeData.versionsWithCharacter}
      closeToPath={result.modalClosePath}
      initialImageSize={routeData.character.imageSize}
    />
  );
}
