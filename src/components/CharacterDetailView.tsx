import type { VersionKey } from '../config/versions';
import type { CharacterRecord } from '../domain/character';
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
