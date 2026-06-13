'use client';

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CharacterCard } from './CharacterCard';
import { FilterPanel, VersionControl } from './FilterPanel';
import { EmptyState } from './StateViews';
import { AFFILIATIONS, GENDERS, REALM_TIERS, WORLDS, type Affiliation, type CharacterData, type CharacterRecord, type Gender, type RealmTier, type World } from '../domain/character';
import { findCharacterByName } from '../domain/characterLookup';
import { characterPath, versionPath } from '../domain/characterRoute';
import { filterCharacters } from '../domain/filterCharacters';
import { normalizeDirectShareText, normalizeShareId, normalizeShareLandingPayload, type ShareLandingPayload } from '../domain/share';
import { useLocalStorageState } from '../hooks/useLocalStorage';
import {
  normalizeVersionKey,
  type VersionKey,
} from '../config/versions';

const CharacterModal = lazy(() =>
  import('./CharacterModal').then((m) => ({ default: m.CharacterModal }))
);

const FAVORITES_KEY = 'daoyuan_character_gallery_favorites';
const VERSION_KEY = 'daoyuan_character_gallery_version';
const SHARE_EXPIRED_PARAM = 'shareExpired';
const SHARE_EXPIRED_TOAST = '分享链接已过期';
const MODAL_ROUTE_NAVIGATION_KEY = 'daoyuan_character_gallery_modal_route_navigation';
const MODAL_ROUTE_NAVIGATION_TTL_MS = 10_000;
let bootShareSearch: string | null = null;

type ShareLandingResolution = {
  payload: ShareLandingPayload | null;
  expired: boolean;
  retryable: boolean;
};

type ModalSelection = {
  name: string;
  shareLanding?: ShareLandingPayload;
};

function sanitizeFavoriteList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.every((item): item is string => typeof item === 'string') ? value : value.filter((item): item is string => typeof item === 'string');
}

function hasShareLandingParams(params: URLSearchParams): boolean {
  return ['share', 'name', 'version', 'rev', 'message', 'fragment', SHARE_EXPIRED_PARAM].some((param) => params.has(param));
}

function readBootShareParams(): URLSearchParams {
  const params = new URLSearchParams(window.location.search);
  if (hasShareLandingParams(params)) {
    bootShareSearch = window.location.search;
    return params;
  }

  return new URLSearchParams(bootShareSearch ?? window.location.search);
}

function clearBootShareParams({ clearUrl }: { clearUrl: boolean }) {
  bootShareSearch = null;
  if (clearUrl && hasShareLandingParams(new URLSearchParams(window.location.search))) {
    window.history.replaceState({}, '', window.location.pathname);
  }
}

function hasVisibleShareContent(payload: ShareLandingPayload): boolean {
  return Boolean(payload.message || payload.fragment);
}

function markModalRouteNavigation(version: VersionKey, name: string) {
  if (typeof window === 'undefined') return;

  try {
    window.sessionStorage.setItem(
      MODAL_ROUTE_NAVIGATION_KEY,
      JSON.stringify({ version, name, timestamp: Date.now() }),
    );
  } catch {
    // sessionStorage can be unavailable in private or restricted contexts.
  }
}

function hasRecentModalRouteNavigation(version: VersionKey, name: string | undefined): boolean {
  if (!name || typeof window === 'undefined') return false;

  try {
    const raw = window.sessionStorage.getItem(MODAL_ROUTE_NAVIGATION_KEY);
    if (!raw) return false;

    const value = JSON.parse(raw) as Partial<{ version: string; name: string; timestamp: number }>;
    const isFresh = typeof value.timestamp === 'number' && Date.now() - value.timestamp <= MODAL_ROUTE_NAVIGATION_TTL_MS;
    return value.version === version && value.name === name && isFresh;
  } catch {
    return false;
  }
}

function clearModalRouteNavigation() {
  if (typeof window === 'undefined') return;

  try {
    window.sessionStorage.removeItem(MODAL_ROUTE_NAVIGATION_KEY);
  } catch {
    // sessionStorage can be unavailable in private or restricted contexts.
  }
}

function shouldDeferInitialGridImages(version: VersionKey, initialSelectedName: string | undefined): boolean {
  return Boolean(initialSelectedName) && !hasRecentModalRouteNavigation(version, initialSelectedName);
}

async function resolveShareLandingPayload(params: URLSearchParams): Promise<ShareLandingResolution> {
  const shareId = normalizeShareId(params.get('share'));
  if (shareId) {
    try {
      const response = await fetch(`/api/share?id=${encodeURIComponent(shareId)}&format=json`);
      if (response.status === 410) {
        return { payload: null, expired: true, retryable: false };
      }
      if (!response.ok) return { payload: null, expired: false, retryable: true };
      return { payload: normalizeShareLandingPayload(await response.json()), expired: false, retryable: false };
    } catch {
      return { payload: null, expired: false, retryable: true };
    }
  }

  return {
    payload: normalizeShareLandingPayload({
      name: params.get('name'),
      version: params.get('version'),
      rev: params.get('rev'),
      message: normalizeDirectShareText(params.get('message')),
      fragment: normalizeDirectShareText(params.get('fragment')),
    }),
    expired: params.get(SHARE_EXPIRED_PARAM) === '1',
    retryable: false,
  };
}

interface GalleryClientProps {
  initialData: CharacterData;
  initialVersion: VersionKey;
  initialSelectedName?: string;
}

export function GalleryClient({ initialData, initialVersion, initialSelectedName }: GalleryClientProps) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [genders, setGenders] = useState<Set<Gender>>(() => new Set(GENDERS));
  const [worlds, setWorlds] = useState<Set<World>>(() => new Set(WORLDS));
  const [realms, setRealms] = useState<Set<RealmTier>>(() => new Set(REALM_TIERS));
  const [affiliations, setAffiliations] = useState<Set<Affiliation>>(() => new Set(AFFILIATIONS));
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [storedFavoriteList, setStoredFavoriteList] = useLocalStorageState<unknown>(FAVORITES_KEY, []);
  const [storedVersion, setStoredVersion] = useLocalStorageState<unknown>(VERSION_KEY, initialVersion);
  const [selected, setSelected] = useState<ModalSelection | null>(() => initialSelectedName ? { name: initialSelectedName } : null);
  const [deferGridImages, setDeferGridImages] = useState(() => shouldDeferInitialGridImages(initialVersion, initialSelectedName));
  const [shareToastMessage, setShareToastMessage] = useState('');
  const bootGenerationRef = useRef(0);
  const initialSelectionRef = useRef(`${initialVersion}:${initialSelectedName ?? ''}`);

  const favoriteList = useMemo(() => sanitizeFavoriteList(storedFavoriteList), [storedFavoriteList]);
  const version = initialVersion;
  const data = initialData;
  const favoriteNames = useMemo(() => new Set(favoriteList), [favoriteList]);

  useEffect(() => {
    if (storedFavoriteList !== favoriteList) setStoredFavoriteList(favoriteList);
  }, [favoriteList, setStoredFavoriteList, storedFavoriteList]);

  useEffect(() => {
    if (storedVersion !== initialVersion) setStoredVersion(initialVersion);
  }, [initialVersion, setStoredVersion, storedVersion]);

  useEffect(() => {
    const selectionKey = `${version}:${initialSelectedName ?? ''}`;
    if (initialSelectionRef.current !== selectionKey) {
      initialSelectionRef.current = selectionKey;
      setSelected(initialSelectedName ? { name: initialSelectedName } : null);
      setDeferGridImages(shouldDeferInitialGridImages(version, initialSelectedName));
    }
  }, [initialSelectedName, version]);

  useEffect(() => {
    if (!shareToastMessage) return;

    const timeout = window.setTimeout(() => setShareToastMessage(''), 2400);
    return () => window.clearTimeout(timeout);
  }, [shareToastMessage]);

  const redirectShareToVersion = useCallback((nextVersion: VersionKey, params: URLSearchParams) => {
    const redirectParams = new URLSearchParams(params);
    const query = redirectParams.toString();
    router.replace(query ? `${versionPath(nextVersion)}?${query}` : versionPath(nextVersion));
  }, [router]);

  useEffect(() => {
    let cancelled = false;
    const bootGeneration = ++bootGenerationRef.current;
    const params = readBootShareParams();
    const isStaleBoot = () => cancelled || bootGeneration !== bootGenerationRef.current;

    async function boot() {
      const landingResolution = await resolveShareLandingPayload(params);
      if (isStaleBoot()) return;
      if (landingResolution.retryable) {
        clearBootShareParams({ clearUrl: false });
        return;
      }

      const landingPayload = landingResolution.payload;
      const requestedVersion = landingPayload?.version ?? normalizeVersionKey(params.get('version'));
      if (requestedVersion && requestedVersion !== version) {
        redirectShareToVersion(requestedVersion, params);
        return;
      }

      clearBootShareParams({ clearUrl: true });

      if (landingResolution.expired) {
        setShareToastMessage(SHARE_EXPIRED_TOAST);
      }

      if (landingPayload) {
        const char = findCharacterByName(data, landingPayload.name);
        if (!char) {
          setShareToastMessage('该人物在此版本不可用');
          return;
        }

        setSelected({
          name: char.name,
          shareLanding: hasVisibleShareContent(landingPayload)
            ? { ...landingPayload, name: char.name, version }
            : undefined,
        });
      }
    }

    boot().catch((reason: unknown) => {
      if (!isStaleBoot()) {
        setShareToastMessage(reason instanceof Error ? reason.message : '分享链接读取失败');
        clearBootShareParams({ clearUrl: true });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [data, redirectShareToVersion, version]);

  const filtered = useMemo(() => {
    return filterCharacters(data.characters, {
      query,
      genders,
      worlds,
      realms,
      affiliations,
      favoritesOnly,
      favoriteNames,
    });
  }, [data, favoriteNames, favoritesOnly, genders, query, realms, affiliations, worlds]);

  function toggleFavorite(name: string) {
    setStoredFavoriteList(favoriteNames.has(name) ? favoriteList.filter((item) => item !== name) : [...favoriteList, name]);
  }

  function selectCharacter(character: CharacterRecord) {
    setSelected({ name: character.name });
    setDeferGridImages(false);
    markModalRouteNavigation(version, character.name);
    router.push(characterPath(version, character.name));
  }

  function closeModal() {
    setSelected(null);
    setDeferGridImages(false);
    clearModalRouteNavigation();
    if (typeof window !== 'undefined' && window.location.pathname !== versionPath(version)) {
      router.push(versionPath(version));
    }
  }

  function selectModalCharacter(character: CharacterRecord) {
    setSelected((current) => current ? { ...current, name: character.name, shareLanding: undefined } : { name: character.name });
    setDeferGridImages(false);
    markModalRouteNavigation(version, character.name);
    router.push(characterPath(version, character.name));
  }

  function changeModalVersion(nextVersion: VersionKey, characterName: string) {
    if (nextVersion === version) return;
    setDeferGridImages(false);
    markModalRouteNavigation(nextVersion, characterName);
    router.push(characterPath(nextVersion, characterName));
  }

  function resetFilters() {
    setQuery('');
    setGenders(new Set(GENDERS));
    setWorlds(new Set(WORLDS));
    setRealms(new Set(REALM_TIERS));
    setAffiliations(new Set(AFFILIATIONS));
    setFavoritesOnly(false);
  }

  const selectedCharacter = selected ? findCharacterByName(data, selected.name) : null;
  const modalCharacters = data.characters;
  const modalFilteredCharacters = filtered;
  const modalShareLanding = selected?.shareLanding && selectedCharacter?.name === selected.shareLanding.name
    ? selected.shareLanding
    : undefined;

  function changeVersion(nextVersion: VersionKey) {
    if (nextVersion === version) return;
    bootGenerationRef.current += 1;
    clearBootShareParams({ clearUrl: true });
    clearModalRouteNavigation();
    setSelected(null);
    setDeferGridImages(false);
    setStoredVersion(nextVersion);
    router.push(versionPath(nextVersion));
  }

  return (
    <main className="l-app-shell">
      <header className="c-page-header">
        <div className="c-page-header__copy">
          <h1>《道渊》人物小全</h1>
        </div>
        <div className="c-page-header__version-control">
          <VersionControl version={version} onVersionChange={changeVersion} />
        </div>
      </header>

      <div className="l-content-layout">
        <FilterPanel
          query={query}
          onQueryChange={setQuery}
          genders={genders}
          onGendersChange={setGenders}
          worlds={worlds}
          onWorldsChange={setWorlds}
          realms={realms}
          onRealmsChange={setRealms}
          affiliations={affiliations}
          onAffiliationsChange={setAffiliations}
          favoritesOnly={favoritesOnly}
          onFavoritesOnlyChange={setFavoritesOnly}
          version={version}
          onVersionChange={changeVersion}
          totalCount={data.characters.length}
          resultCount={filtered.length}
          onResetFilters={resetFilters}
        />

        <div className="l-results-panel">
          {filtered.length === 0 ? (
            <EmptyState />
          ) : (
            <section className="l-character-grid" aria-label="人物列表">
              {filtered.map((character) => (
                <CharacterCard
                  key={character.id}
                  character={character}
                  version={version}
                  favorite={favoriteNames.has(character.name)}
                  onToggleFavorite={toggleFavorite}
                  onOpen={selectCharacter}
                  deferImage={deferGridImages}
                />
              ))}
            </section>
          )}
        </div>
      </div>

      {selected && selectedCharacter && (
        <Suspense fallback={null}>
          <CharacterModal
            character={selectedCharacter}
            allCharacters={modalCharacters}
            filteredCharacters={modalFilteredCharacters}
            version={version}
            onVersionChange={changeModalVersion}
            onClose={closeModal}
            favoriteNames={favoriteNames}
            onToggleFavorite={toggleFavorite}
            onSelectCharacter={selectModalCharacter}
            shareLanding={modalShareLanding}
          />
        </Suspense>
      )}

      {shareToastMessage ? (
        <div role="status" className="c-share-toast">
          {shareToastMessage}
        </div>
      ) : null}
    </main>
  );
}
