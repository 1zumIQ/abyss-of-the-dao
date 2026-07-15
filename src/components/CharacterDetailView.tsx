import type { VersionKey } from '@/modules/catalog/versioning';
import type { CharacterRecord } from '@/modules/catalog/character/domain';
import { StandaloneCharacterPage } from './StandaloneCharacterPage';

interface CharacterDetailViewProps {
  character: CharacterRecord;
  version: VersionKey;
  navigationCharacters?: CharacterRecord[];
}

export function CharacterDetailView({
  character,
  version,
  navigationCharacters = [character],
}: CharacterDetailViewProps) {
  return (
    <StandaloneCharacterPage
      character={character}
      version={version}
      navigationCharacters={navigationCharacters}
    />
  );
}
