'use client';

import { useCallback, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import type { VersionKey } from '../config/versions';
import type { CharacterRecord } from '../domain/character';
import { characterPath, versionPath } from '../domain/characterRoute';
import type { ShareLandingPayload } from '../domain/share';
import { CharacterDetailContent } from './CharacterDetailContent';
import { useUserPreferences } from './UserPreferencesProvider';

type CharacterModalShellProps = {
  character: CharacterRecord;
  version: VersionKey;
  navigationCharacters: CharacterRecord[];
  shareLanding?: ShareLandingPayload;
};

function canonicalCharacterForName(characters: CharacterRecord[], name: string): CharacterRecord | undefined {
  return characters.find((item) => item.name === name || item.aliases.includes(name));
}

export function CharacterModalShell({
  character,
  version,
  navigationCharacters,
  shareLanding,
}: CharacterModalShellProps) {
  const router = useRouter();
  const dialogRef = useRef<HTMLElement>(null);
  const { favoriteNames, toggleFavorite, defaultVersion } = useUserPreferences();
  const favorite = favoriteNames.has(character.name);
  const backgroundPath = versionPath(defaultVersion);

  const closeModal = useCallback(() => {
    if (window.history.length > 1) {
      router.back();
      return;
    }
    router.replace(backgroundPath);
  }, [backgroundPath, router]);

  const navigateToCharacter = useCallback((name: string) => {
    const target = canonicalCharacterForName(navigationCharacters, name);
    if (!target || target.name === character.name) return;
    router.push(characterPath(version, target.name));
  }, [character.name, navigationCharacters, router, version]);

  const changeVersion = useCallback((nextVersion: VersionKey, characterName: string) => {
    router.push(characterPath(nextVersion, characterName));
  }, [router]);

  const orderedCharacters = useMemo(() => navigationCharacters, [navigationCharacters]);

  return (
    <div className="l-modal-backdrop" role="presentation" onMouseDown={closeModal}>
      <div className="l-modal-wrapper" onMouseDown={(event) => event.stopPropagation()}>
        <section
          ref={dialogRef}
          className="c-character-modal c-character-modal--fg"
          role="dialog"
          aria-modal="true"
          aria-label={character.name}
          tabIndex={0}
        >
          <CharacterDetailContent
            character={character}
            version={version}
            navigationCharacters={orderedCharacters}
            favorite={favorite}
            onToggleFavorite={toggleFavorite}
            onVersionChange={changeVersion}
            onNavigate={navigateToCharacter}
            shareLanding={shareLanding}
          />
          <button type="button" className="c-icon-button c-character-modal__control-btn c-character-modal__close-btn" aria-label="关闭详情" onClick={closeModal}>
            ×
          </button>
        </section>
      </div>
    </div>
  );
}
