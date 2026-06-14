'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, X } from 'lucide-react';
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
const MODAL_NAVIGATION_DEPTH_STORAGE_KEY = 'daoyuan_modal_navigation_depth';

type CharacterModalShellProps = {
  character: CharacterRecord;
  version: VersionKey;
  navigationCharacters: CharacterRecord[];
  shareLanding?: ShareLandingPayload;
};

function canonicalCharacterForName(characters: CharacterRecord[], name: string): CharacterRecord | undefined {
  return characters.find((item) => item.name === name || item.aliases.includes(name));
}

function normalizeModalNavigationDepth(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.trunc(value);
}

function readModalNavigationDepth(): number {
  if (typeof window === 'undefined') return 0;

  try {
    const storedDepth = window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY);
    return normalizeModalNavigationDepth(Number.parseInt(storedDepth ?? '', 10));
  } catch {
    return 0;
  }
}

function writeModalNavigationDepth(depth: number) {
  if (typeof window === 'undefined') return;

  try {
    if (depth > 0) {
      window.sessionStorage.setItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY, String(depth));
      return;
    }
    window.sessionStorage.removeItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY);
  } catch {
    // Session storage can be unavailable in private or constrained browser contexts.
  }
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
  const [modalNavigationDepth, setModalNavigationDepth] = useState(readModalNavigationDepth);
  const modalNavigationDepthRef = useRef(modalNavigationDepth);
  const { favoriteNames, toggleFavorite } = useUserPreferences();
  const favorite = favoriteNames.has(character.name);
  const backgroundPath = versionPath(version);
  const backgroundPathRef = useRef(backgroundPath);

  useEffect(() => {
    routerRef.current = router;
    backgroundPathRef.current = backgroundPath;
  }, [backgroundPath, router]);

  const updateModalNavigationDepth = useCallback((nextDepth: number) => {
    const normalizedDepth = normalizeModalNavigationDepth(nextDepth);
    modalNavigationDepthRef.current = normalizedDepth;
    writeModalNavigationDepth(normalizedDepth);
    setModalNavigationDepth(normalizedDepth);
  }, []);

  const incrementModalNavigationDepth = useCallback(() => {
    updateModalNavigationDepth(modalNavigationDepthRef.current + 1);
  }, [updateModalNavigationDepth]);

  const pushModalRoute = useCallback((path: string) => {
    incrementModalNavigationDepth();
    routerRef.current.push(path);
  }, [incrementModalNavigationDepth]);

  const closeModal = useCallback(() => {
    const depth = modalNavigationDepthRef.current;
    if (depth > 0 && typeof window.history.go === 'function') {
      window.history.go(-(depth + 1));
      updateModalNavigationDepth(0);
      return;
    }
    if (depth > 0) {
      updateModalNavigationDepth(0);
    }

    if (window.history.length > 1) {
      routerRef.current.back();
      return;
    }
    routerRef.current.replace(backgroundPathRef.current);
  }, [updateModalNavigationDepth]);

  const goBackToPreviousModalCharacter = useCallback(() => {
    const depth = modalNavigationDepthRef.current;
    if (depth <= 0) return;

    updateModalNavigationDepth(depth - 1);
    routerRef.current.back();
  }, [updateModalNavigationDepth]);

  const navigateToCharacter = useCallback((name: string) => {
    const target = canonicalCharacterForName(navigationCharacters, name);
    if (!target || target.name === character.name) return;
    pushModalRoute(characterPath(version, target.name));
  }, [character.name, navigationCharacters, pushModalRoute, version]);

  const changeVersion = useCallback((nextVersion: VersionKey, characterName: string) => {
    pushModalRoute(characterPath(nextVersion, characterName));
  }, [pushModalRoute]);

  const orderedCharacters = useMemo(() => navigationCharacters, [navigationCharacters]);
  const currentNavigationIndex = useMemo(
    () => orderedCharacters.findIndex((item) => item.name === character.name),
    [character.name, orderedCharacters],
  );
  const canNavigateCharacters = orderedCharacters.length > 1 && currentNavigationIndex !== -1;
  const previousCharacter = canNavigateCharacters
    ? orderedCharacters[(currentNavigationIndex - 1 + orderedCharacters.length) % orderedCharacters.length]
    : undefined;
  const nextCharacter = canNavigateCharacters
    ? orderedCharacters[(currentNavigationIndex + 1) % orderedCharacters.length]
    : undefined;

  const navigateToPreviousCharacter = useCallback(() => {
    if (!previousCharacter) return;
    pushModalRoute(characterPath(version, previousCharacter.name));
  }, [previousCharacter, pushModalRoute, version]);

  const navigateToNextCharacter = useCallback(() => {
    if (!nextCharacter) return;
    pushModalRoute(characterPath(version, nextCharacter.name));
  }, [nextCharacter, pushModalRoute, version]);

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
        <button
          type="button"
          className="c-modal-wrapper__desktop-nav-btn c-modal-wrapper__desktop-nav-btn--prev"
          onClick={navigateToPreviousCharacter}
          disabled={!canNavigateCharacters}
          aria-label="上一个角色"
        >
          <ChevronLeft aria-hidden="true" className="w-6 h-6" />
        </button>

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
          {modalNavigationDepth > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="c-icon-button c-character-modal__control-btn c-character-modal__back-btn"
              aria-label="返回上一角色"
              onClick={goBackToPreviousModalCharacter}
            >
              <ArrowLeft aria-hidden="true" className="size-5" />
            </Button>
          ) : null}
          <button
            type="button"
            className="c-modal-wrapper__mobile-nav-overlay-btn c-modal-wrapper__mobile-nav-overlay-btn--prev"
            onClick={navigateToPreviousCharacter}
            disabled={!canNavigateCharacters}
            aria-label="上一个角色"
          >
            <ChevronLeft aria-hidden="true" className="w-5 h-5" />
          </button>
          <button
            type="button"
            className="c-modal-wrapper__mobile-nav-overlay-btn c-modal-wrapper__mobile-nav-overlay-btn--next"
            onClick={navigateToNextCharacter}
            disabled={!canNavigateCharacters}
            aria-label="下一个角色"
          >
            <ChevronRight aria-hidden="true" className="w-5 h-5" />
          </button>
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
        <button
          type="button"
          className="c-modal-wrapper__desktop-nav-btn c-modal-wrapper__desktop-nav-btn--next"
          onClick={navigateToNextCharacter}
          disabled={!canNavigateCharacters}
          aria-label="下一个角色"
        >
          <ChevronRight aria-hidden="true" className="w-6 h-6" />
        </button>
      </div>
    </div>
  );
}
