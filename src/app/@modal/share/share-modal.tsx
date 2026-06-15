import { CharacterModalShell, MissingCharacterModalShell } from '../../../components/CharacterModalShell';
import { characterImageFor, type CharacterRecord } from '../../../domain/character';
import { getModalCharacterRouteData } from '../../../server/character-data';
import { resolveCachedImageSize } from '../../../server/image-size';
import type { ReadyShareLanding } from '../../../server/share-landing';

function navigationEntryToCharacter(entry: { id: number; name: string; aliases: string[] }): CharacterRecord {
  return {
    id: entry.id,
    name: entry.name,
    aliases: entry.aliases,
    enabled: true,
    sourceComment: '',
    affiliation: '',
    identity: '',
    position: '',
    gender: '未知',
    world: '未知',
    realm: '未知',
    realmTier: '未知',
    appearance: '',
    personality: '',
    ability: '',
    deeds: '',
    rawText: '',
    image: '',
  };
}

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

  const initialImageSize = await resolveCachedImageSize(characterImageFor(routeData.character, result.version));

  return (
    <CharacterModalShell
      character={routeData.character}
      version={result.version}
      navigationVersion={result.version}
      navigationCharacters={routeData.charactersForNavigation.map(navigationEntryToCharacter)}
      shareLanding={result.shareLanding}
      availableVersions={routeData.versionsWithCharacter}
      closeToPath={result.modalClosePath}
      initialImageSize={initialImageSize}
    />
  );
}
