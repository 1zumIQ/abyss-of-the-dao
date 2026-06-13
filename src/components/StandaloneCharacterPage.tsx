import Link from 'next/link';
import type { VersionKey } from '../config/versions';
import type { CharacterRecord } from '../domain/character';
import { versionPath } from '../domain/characterRoute';
import { CharacterDetailContent } from './CharacterDetailContent';

export function StandaloneCharacterPage({
  character,
  version,
  navigationCharacters,
}: {
  character: CharacterRecord;
  version: VersionKey;
  navigationCharacters: CharacterRecord[];
}) {
  return (
    <main className="l-app-shell c-character-detail">
      <h1 className="sr-only">{character.name}</h1>
      <nav className="c-character-detail__nav" aria-label="详情导航">
        <Link href={versionPath(version)}>返回人物列表</Link>
      </nav>
      <article className="c-character-detail__body">
        <CharacterDetailContent
          character={character}
          version={version}
          navigationCharacters={navigationCharacters}
          favorite={false}
          showDesktopActions={false}
          showVersionSelect={false}
          linkCharacters={false}
        />
      </article>
    </main>
  );
}
