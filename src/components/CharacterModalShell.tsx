'use client';

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import type { VersionKey } from '../config/versions';
import type { CharacterRecord } from '../domain/character';
import { characterPath, versionPath } from '../domain/characterRoute';
import type { ShareLandingPayload } from '../domain/share';
import { CharacterDetailContent } from './CharacterDetailContent';
import { FavoriteButton } from './FavoriteButton';
import { ShareButton } from './ShareButton';
import { useUserPreferences } from './UserPreferencesProvider';

const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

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
  const routerRef = useRef(router);
  const dialogRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const priorFocusRef = useRef<HTMLElement | null>(null);
  const { favoriteNames, toggleFavorite, defaultVersion } = useUserPreferences();
  const favorite = favoriteNames.has(character.name);
  const backgroundPath = versionPath(defaultVersion);
  const backgroundPathRef = useRef(backgroundPath);

  useEffect(() => {
    routerRef.current = router;
    backgroundPathRef.current = backgroundPath;
  }, [backgroundPath, router]);

  const closeModal = useCallback(() => {
    if (window.history.length > 1) {
      routerRef.current.back();
      return;
    }
    routerRef.current.replace(backgroundPathRef.current);
  }, []);

  const navigateToCharacter = useCallback((name: string) => {
    const target = canonicalCharacterForName(navigationCharacters, name);
    if (!target || target.name === character.name) return;
    router.push(characterPath(version, target.name));
  }, [character.name, navigationCharacters, router, version]);

  const changeVersion = useCallback((nextVersion: VersionKey, characterName: string) => {
    router.push(characterPath(nextVersion, characterName));
  }, [router]);

  const orderedCharacters = useMemo(() => navigationCharacters, [navigationCharacters]);

  useEffect(() => {
    priorFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const scrollY = window.scrollY;
    const previousBodyStyle = {
      overflow: document.body.style.overflow,
      position: document.body.style.position,
      top: document.body.style.top,
      width: document.body.style.width,
    };

    closeButtonRef.current?.focus();
    document.body.style.overflow = 'hidden';
    document.body.style.position = 'fixed';
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = '100%';

    function focusableElements() {
      return Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? [])
        .filter((element) => element.tabIndex >= 0);
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeModal();
        return;
      }

      if (event.key !== 'Tab') return;

      const focusable = focusableElements();
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;

      const activeElement = document.activeElement;
      if (!dialogRef.current?.contains(activeElement)) {
        event.preventDefault();
        if (event.shiftKey) last.focus();
        else first.focus();
      } else if (event.shiftKey && activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousBodyStyle.overflow;
      document.body.style.position = previousBodyStyle.position;
      document.body.style.top = previousBodyStyle.top;
      document.body.style.width = previousBodyStyle.width;
      if (scrollY > 0) window.scrollTo(0, scrollY);
      priorFocusRef.current?.focus();
    };
  }, [closeModal]);

  return (
    <div className="l-modal-backdrop" role="presentation" onMouseDown={closeModal}>
      <div className="l-modal-wrapper" onMouseDown={(event) => event.stopPropagation()}>
        <section
          ref={dialogRef}
          className="c-character-modal c-character-modal--fg c-character-modal--route is-collapsed"
          role="dialog"
          aria-modal="true"
          aria-label={character.name}
          tabIndex={0}
        >
          <div className="c-character-modal__absolute-controls">
            <ShareButton
              characterName={character.name}
              version={version}
              triggerClassName="c-icon-button c-character-modal__control-btn"
            />
            <FavoriteButton
              characterName={character.name}
              favorite={favorite}
              onToggleFavorite={toggleFavorite}
              className="c-character-modal__control-btn"
            />
            <Button
              ref={closeButtonRef}
              type="button"
              variant="ghost"
              size="icon"
              className="c-icon-button c-character-modal__control-btn c-character-modal__close-btn"
              aria-label="关闭详情"
              onClick={closeModal}
            >
              <X aria-hidden="true" className="size-5" />
            </Button>
          </div>
          <CharacterDetailContent
            character={character}
            version={version}
            navigationCharacters={orderedCharacters}
            favorite={favorite}
            onToggleFavorite={toggleFavorite}
            onVersionChange={changeVersion}
            onNavigate={navigateToCharacter}
            shareLanding={shareLanding}
            showDesktopActions={false}
          />
        </section>
      </div>
    </div>
  );
}
