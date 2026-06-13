'use client';

import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { CharacterCard } from './CharacterCard';
import { FilterPanel, VersionControl } from './FilterPanel';
import { EmptyState } from './StateViews';
import { AFFILIATIONS, GENDERS, REALM_TIERS, WORLDS, type Affiliation, type CharacterData, type CharacterRecord, type Gender, type RealmTier, type World } from '../domain/character';
import { findCharacterByName } from '../domain/characterLookup';
import { characterPath, versionPath } from '../domain/characterRoute';
import { loadModalCharacterByName } from '../data/modalCharacterData';
import { filterCharacters } from '../domain/filterCharacters';
import { normalizeDirectShareText, normalizeShareId, normalizeShareLandingPayload, type ShareLandingPayload } from '../domain/share';
import { useLocalStorageState } from '../hooks/useLocalStorage';
import { VERSION_LABELS, type VersionKey } from '../config/versions';
import { ModalVersionState } from './ModalVersionState';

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
  version: VersionKey;
  shareLanding?: ShareLandingPayload;
};

type ModalDataState =
  | { kind: 'idle'; key: string }
  | { kind: 'loading'; key: string }
  | { kind: 'ready'; key: string; character: CharacterRecord }
  | { kind: 'error'; key: string; message: string }
  | { kind: 'unavailable'; key: string; message: string };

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
  const pathname = usePathname();
  const [query, setQuery] = useState('');
  const [genders, setGenders] = useState<Set<Gender>>(() => new Set(GENDERS));
  const [worlds, setWorlds] = useState<Set<World>>(() => new Set(WORLDS));
  const [realms, setRealms] = useState<Set<RealmTier>>(() => new Set(REALM_TIERS));
  const [affiliations, setAffiliations] = useState<Set<Affiliation>>(() => new Set(AFFILIATIONS));
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [storedFavoriteList, setStoredFavoriteList] = useLocalStorageState<unknown>(FAVORITES_KEY, []);
  const [storedVersion, setStoredVersion] = useLocalStorageState<unknown>(VERSION_KEY, initialVersion);
  const [selected, setSelected] = useState<ModalSelection | null>(() => initialSelectedName ? { name: initialSelectedName, version: initialVersion } : null);
  const [modalDataState, setModalDataState] = useState<ModalDataState>({ kind: 'idle', key: '' });
  const [deferGridImages, setDeferGridImages] = useState(() => shouldDeferInitialGridImages(initialVersion, initialSelectedName));
  const [shareToastMessage, setShareToastMessage] = useState('');
  const bootGenerationRef = useRef(0);
  const initialSelectionRef = useRef(`${initialVersion}:${initialSelectedName ?? ''}`);

  useEffect(() => {
    if (!pathname) return;
    const parts = pathname.split('/').filter(Boolean);
    if (parts.length >= 3 && parts[1] === 'characters') {
      const routeName = decodeURIComponent(parts[2]);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelected((current) => {
        if (current?.name === routeName && current?.version === initialVersion) return current;
        return { name: routeName, version: initialVersion };
      });
      setDeferGridImages(false);
    } else if (parts.length === 1 || (parts.length === 2 && parts[1] !== 'characters')) {
      setSelected((current) => {
        if (current && current.version === initialVersion) {
          return null;
        }
        return current;
      });
    }
  }, [pathname, initialVersion]);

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
      setSelected(initialSelectedName ? { name: initialSelectedName, version } : null);
      setDeferGridImages(shouldDeferInitialGridImages(version, initialSelectedName));
    }
  }, [initialSelectedName, version]);

  useEffect(() => {
    if (!shareToastMessage) return;

    const timeout = window.setTimeout(() => setShareToastMessage(''), 2400);
    return () => window.clearTimeout(timeout);
  }, [shareToastMessage]);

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
      clearBootShareParams({ clearUrl: true });

      if (landingResolution.expired) {
        setShareToastMessage(SHARE_EXPIRED_TOAST);
      }

      if (landingPayload) {
        const payloadVersion = landingPayload.version;
        if (!payloadVersion) return;
        if (payloadVersion === version && !findCharacterByName(data, landingPayload.name)) {
          setShareToastMessage('该人物在此版本不可用');
          return;
        }

        setSelected({
          name: landingPayload.name,
          version: payloadVersion,
          shareLanding: hasVisibleShareContent(landingPayload)
            ? { ...landingPayload, version: payloadVersion }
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
  }, [data, version]);

  const selectedName = selected?.name;
  const selectedVersion = selected?.version;

  useEffect(() => {
    if (!selectedName || !selectedVersion || selectedVersion === version) {
      return;
    }

    const key = `${selectedVersion}:${selectedName}`;
    let cancelled = false;

    loadModalCharacterByName(selectedVersion, selectedName)
      .then((character) => {
        if (cancelled) return;
        if (!character) {
          setModalDataState({
            kind: 'unavailable',
            key,
            message: `该人物在 ${VERSION_LABELS[selectedVersion]} 版本不可用`,
          });
          return;
        }

        setModalDataState({ kind: 'ready', key, character });
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setModalDataState({
          kind: 'error',
          key,
          message: reason instanceof Error ? reason.message : '详情版本读取失败',
        });
      });

    return () => {
      cancelled = true;
    };
  }, [selectedName, selectedVersion, version]);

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
    setSelected({ name: character.name, version });
    setDeferGridImages(false);
    markModalRouteNavigation(version, character.name);
    window.history.pushState(null, '', characterPath(version, character.name));
  }

  function closeModal() {
    setSelected(null);
    setModalDataState({ kind: 'idle', key: '' });
    setDeferGridImages(false);
    clearModalRouteNavigation();
    if (typeof window !== 'undefined' && window.location.pathname !== versionPath(version)) {
      window.history.pushState(null, '', versionPath(version));
    }
  }

  function selectModalCharacter(character: CharacterRecord) {
    const nextVersion = selected?.version ?? version;
    setSelected((current) => current ? { ...current, name: character.name, version: nextVersion, shareLanding: undefined } : { name: character.name, version: nextVersion });
    setDeferGridImages(false);
    if (nextVersion === version) {
      markModalRouteNavigation(version, character.name);
      window.history.pushState(null, '', characterPath(version, character.name));
    }
  }

  function changeModalVersion(nextVersion: VersionKey, characterName: string) {
    if (selected?.version === nextVersion) return;
    setDeferGridImages(false);
    clearModalRouteNavigation();
    setSelected((current) => current
      ? { ...current, name: characterName, version: nextVersion, shareLanding: undefined }
      : { name: characterName, version: nextVersion });
  }

  function resetFilters() {
    setQuery('');
    setGenders(new Set(GENDERS));
    setWorlds(new Set(WORLDS));
    setRealms(new Set(REALM_TIERS));
    setAffiliations(new Set(AFFILIATIONS));
    setFavoritesOnly(false);
  }

  const modalLoadKey = selected ? `${selected.version}:${selected.name}` : '';
  const pageSelectedCharacter = selected ? findCharacterByName(data, selected.name) : null;
  const selectedCharacter = selected
    ? selected.version === version
      ? pageSelectedCharacter
      : modalDataState.kind === 'ready' && modalDataState.key === modalLoadKey
        ? modalDataState.character
        : null
    : null;
  const modalStatus = selected
    ? selected.version === version
      ? selectedCharacter
        ? { kind: 'ready' as const }
        : { kind: 'unavailable' as const, message: `该人物在 ${VERSION_LABELS[selected.version]} 版本不可用` }
      : modalDataState.key === modalLoadKey
        ? modalDataState.kind === 'ready'
          ? { kind: 'ready' as const }
          : modalDataState.kind === 'idle'
            ? { kind: 'loading' as const }
            : modalDataState
        : { kind: 'loading' as const }
    : { kind: 'ready' as const };
  const modalCharacters = selected?.version === version ? data.characters : selectedCharacter ? [selectedCharacter] : [];
  const modalFilteredCharacters = selected?.version === version ? filtered : selectedCharacter ? [selectedCharacter] : [];
  const modalShareLanding = selected?.shareLanding && selectedCharacter
    ? { ...selected.shareLanding, name: selectedCharacter.name, version: selected.version }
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

      {selected && modalStatus.kind !== 'ready' && (
        <ModalVersionState
          selectedName={selected.name}
          version={selected.version}
          status={modalStatus}
          onVersionChange={(nextVersion) => changeModalVersion(nextVersion, selected.name)}
          onClose={closeModal}
        />
      )}

      {selected && selectedCharacter && modalStatus.kind === 'ready' && (
        <Suspense fallback={null}>
          <CharacterModal
            character={selectedCharacter}
            allCharacters={modalCharacters}
            filteredCharacters={modalFilteredCharacters}
            version={selected.version}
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
