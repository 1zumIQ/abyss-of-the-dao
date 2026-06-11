import { lazy, Suspense, useEffect, useMemo, useState, type ComponentType } from 'react';
import { CharacterCard } from './components/CharacterCard';
import { FilterPanel, VersionControl } from './components/FilterPanel';
import { EmptyState, ErrorState, LoadingState } from './components/StateViews';
import { AFFILIATIONS, GENDERS, REALM_TIERS, WORLDS, type Affiliation, type CharacterData, type CharacterRecord, type Gender, type RealmTier, type World } from './domain/character';
import { findCharacterByName } from './domain/characterLookup';
import { filterCharacters } from './domain/filterCharacters';
import { normalizeDirectShareText, normalizeShareId, normalizeShareLandingPayload, type ShareLandingPayload } from './domain/share';
import { useCharacterDataCache } from './hooks/useCharacterDataCache';
import { useLocalStorageState } from './hooks/useLocalStorage';
import {
  DEFAULT_VERSION_KEY,
  VERSION_LABELS,
  normalizeVersionKey,
  type VersionKey,
} from '../shared/version';

type CharacterModalBridgeProps = {
  character: CharacterRecord;
  allCharacters: CharacterRecord[];
  filteredCharacters: CharacterRecord[];
  version: VersionKey;
  onVersionChange: (value: VersionKey) => void;
  onClose: () => void;
  favoriteNames: Set<string>;
  onToggleFavorite: (name: string) => void;
  onSelectCharacter?: (character: CharacterRecord) => void;
  shareLanding?: ShareLandingPayload;
};

const CharacterModal = lazy(() =>
  import('./components/CharacterModal').then((m) => ({ default: m.CharacterModal as ComponentType<CharacterModalBridgeProps> }))
);

const FAVORITES_KEY = 'daoyuan_character_gallery_favorites';
const VERSION_KEY = 'daoyuan_character_gallery_version';
const SHARE_EXPIRED_PARAM = 'shareExpired';
const SHARE_EXPIRED_TOAST = '分享链接已过期';
let bootShareSearch: string | null = null;

type ShareLandingResolution = {
  payload: ShareLandingPayload | null;
  expired: boolean;
};

type ModalSelection = {
  name: string;
  version: VersionKey;
  shareLanding?: ShareLandingPayload;
};

type ModalStatus =
  | { kind: 'ready' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'unavailable'; message: string };

function ModalVersionState({
  selectedName,
  version,
  status,
  onVersionChange,
  onClose,
}: {
  selectedName: string;
  version: VersionKey;
  status: ModalStatus;
  onVersionChange: (nextVersion: VersionKey) => void;
  onClose: () => void;
}) {
  void onVersionChange;
  const message = status.kind === 'loading'
    ? `正在读取 ${VERSION_LABELS[version]} 版本`
    : status.kind === 'ready'
      ? ''
      : status.message;

  return (
    <section role="dialog" aria-modal="true" aria-label={selectedName} className="character-modal is-fg-card">
      <div className="modal-content">
        <div className="modal-summary">
          <div className="modal-header">
            <h2>{selectedName}</h2>
            <button type="button" className="icon-button modal-close" aria-label="关闭详情" onClick={onClose}>
              x
            </button>
          </div>
          {message ? <p role="status">{message}</p> : null}
        </div>
      </div>
    </section>
  );
}

function sanitizeFavoriteList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.every((item): item is string => typeof item === 'string') ? value : value.filter((item): item is string => typeof item === 'string');
}

function sanitizeVersion(value: unknown): VersionKey {
  return normalizeVersionKey(value) ?? DEFAULT_VERSION_KEY;
}

function hasShareLandingParams(params: URLSearchParams): boolean {
  return ['share', 'name', 'version', 'rev', 'message', 'fragment', SHARE_EXPIRED_PARAM].some((param) => params.has(param));
}

function readBootShareParams(): URLSearchParams {
  const params = new URLSearchParams(window.location.search);
  if (hasShareLandingParams(params)) {
    bootShareSearch = window.location.search;
    window.history.replaceState({}, '', window.location.pathname);
    return params;
  }

  return new URLSearchParams(bootShareSearch ?? window.location.search);
}

function clearBootShareParams() {
  bootShareSearch = null;
}

function hasVisibleShareContent(payload: ShareLandingPayload): boolean {
  return Boolean(payload.message || payload.fragment);
}

async function resolveShareLandingPayload(params: URLSearchParams): Promise<ShareLandingResolution> {
  const shareId = normalizeShareId(params.get('share'));
  if (shareId) {
    try {
      const response = await fetch(`/api/share?id=${encodeURIComponent(shareId)}&format=json`);
      if (response.status === 410) {
        return { payload: null, expired: true };
      }
      if (!response.ok) return { payload: null, expired: false };
      return { payload: normalizeShareLandingPayload(await response.json()), expired: false };
    } catch {
      return { payload: null, expired: false };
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
  };
}

export function App() {
  const [data, setData] = useState<CharacterData | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [genders, setGenders] = useState<Set<Gender>>(() => new Set(GENDERS));
  const [worlds, setWorlds] = useState<Set<World>>(() => new Set(WORLDS));
  const [realms, setRealms] = useState<Set<RealmTier>>(() => new Set(REALM_TIERS));
  const [affiliations, setAffiliations] = useState<Set<Affiliation>>(() => new Set(AFFILIATIONS));
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [storedFavoriteList, setStoredFavoriteList] = useLocalStorageState<unknown>(FAVORITES_KEY, []);
  const [storedVersion, setStoredVersion] = useLocalStorageState<unknown>(VERSION_KEY, DEFAULT_VERSION_KEY);
  const [selected, setSelected] = useState<ModalSelection | null>(null);
  const [modalError, setModalError] = useState('');
  const [shareToastMessage, setShareToastMessage] = useState('');
  const { cache: dataCache, loadVersion } = useCharacterDataCache();

  const favoriteList = useMemo(() => sanitizeFavoriteList(storedFavoriteList), [storedFavoriteList]);
  const version = useMemo(() => sanitizeVersion(storedVersion), [storedVersion]);
  const favoriteNames = useMemo(() => new Set(favoriteList), [favoriteList]);

  useEffect(() => {
    if (storedFavoriteList !== favoriteList) setStoredFavoriteList(favoriteList);
  }, [favoriteList, setStoredFavoriteList, storedFavoriteList]);

  useEffect(() => {
    if (storedVersion !== version) setStoredVersion(version);
  }, [setStoredVersion, storedVersion, version]);

  useEffect(() => {
    if (!shareToastMessage) return;

    const timeout = window.setTimeout(() => setShareToastMessage(''), 2400);
    return () => window.clearTimeout(timeout);
  }, [shareToastMessage]);

  useEffect(() => {
    let cancelled = false;
    const params = readBootShareParams();

    async function boot() {
      setError('');

      const landingResolution = await resolveShareLandingPayload(params);
      if (cancelled) return;

      const landingPayload = landingResolution.payload;
      const requestedVersion = landingPayload?.version ?? normalizeVersionKey(params.get('version'));
      const pageData = await loadVersion(version);
      if (cancelled) return;

      if (landingResolution.expired) {
        setShareToastMessage(SHARE_EXPIRED_TOAST);
      }

      setData(pageData);

      if (landingPayload) {
        const modalVersion = requestedVersion ?? version;
        const modalData = modalVersion === version ? pageData : await loadVersion(modalVersion);
        if (cancelled) return;

        const char = findCharacterByName(modalData, landingPayload.name);
        setSelected({
          name: char?.name ?? landingPayload.name,
          version: modalVersion,
          shareLanding: char && hasVisibleShareContent(landingPayload)
            ? { ...landingPayload, name: char.name }
            : undefined,
        });
      }

      clearBootShareParams();
    }

    boot().catch((reason: unknown) => {
      if (!cancelled) {
        const message = reason instanceof Error ? reason.message : '人物数据加载失败';
        if (!data) setError(message);
        else setShareToastMessage(message);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [data, loadVersion, version]);

  useEffect(() => {
    if (!selected) return;
    if (dataCache[selected.version]) {
      setModalError('');
      return;
    }

    let cancelled = false;
    setModalError('');

    loadVersion(selected.version).catch((reason: unknown) => {
      if (!cancelled) {
        setModalError(reason instanceof Error ? reason.message : `无法加载 ${VERSION_LABELS[selected.version]} 版本`);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [dataCache, loadVersion, selected]);

  const filtered = useMemo(() => {
    if (!data) return [];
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
  }

  function closeModal() {
    setSelected(null);
    setModalError('');
  }

  function selectModalCharacter(character: CharacterRecord) {
    setSelected((current) => current ? { ...current, name: character.name, shareLanding: undefined } : { name: character.name, version });
  }

  function changeModalVersion(nextVersion: VersionKey) {
    setSelected((current) => current ? { ...current, version: nextVersion, shareLanding: undefined } : current);
  }

  function retry() {
    window.location.reload();
  }

  function resetFilters() {
    setQuery('');
    setGenders(new Set(GENDERS));
    setWorlds(new Set(WORLDS));
    setRealms(new Set(REALM_TIERS));
    setAffiliations(new Set(AFFILIATIONS));
    setFavoritesOnly(false);
  }

  const modalData = selected ? (dataCache[selected.version] ?? null) : null;
  const selectedCharacter = selected ? findCharacterByName(modalData, selected.name) : null;
  const modalCharacters = modalData?.characters ?? [];
  const modalFilteredCharacters = selected?.version === version ? filtered : modalCharacters;
  const modalStatus: ModalStatus = selected
    ? modalError
      ? { kind: 'error', message: modalError }
      : !modalData
        ? { kind: 'loading' }
        : selectedCharacter
          ? { kind: 'ready' }
          : { kind: 'unavailable', message: '该人物在此版本不可用' }
    : { kind: 'ready' };
  const modalShareLanding = selected?.shareLanding && selectedCharacter?.name === selected.shareLanding.name
    ? selected.shareLanding
    : undefined;

  function changeVersion(nextVersion: VersionKey) {
    if (nextVersion === version) return;
    setSelected(null);
    setModalError('');
    setStoredVersion(nextVersion);
  }

  if (error) return <ErrorState message={error} onRetry={retry} />;
  if (!data) return <LoadingState />;

  return (
    <main className="app-shell">
      <header className="page-header">
        <div className="page-header-copy">
          <h1>《道渊》人物小全</h1>
        </div>
        <div className="page-version-control">
          <VersionControl version={version} onVersionChange={changeVersion} />
        </div>
      </header>

      <div className="content-layout">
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

        <div className="results-panel">
          {filtered.length === 0 ? (
            <EmptyState />
          ) : (
            <section className="character-grid" aria-label="人物列表">
              {filtered.map((character) => (
                <CharacterCard
                  key={character.id}
                  character={character}
                  version={version}
                  favorite={favoriteNames.has(character.name)}
                  onToggleFavorite={toggleFavorite}
                  onOpen={selectCharacter}
                />
              ))}
            </section>
          )}
        </div>
      </div>

      {selected && (
        <Suspense fallback={null}>
          {selectedCharacter && modalStatus.kind === 'ready' ? (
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
          ) : (
            <ModalVersionState
              selectedName={selected.name}
              version={selected.version}
              status={modalStatus}
              onVersionChange={changeModalVersion}
              onClose={closeModal}
            />
          )}
        </Suspense>
      )}

      {shareToastMessage ? (
        <div role="status" className="share-toast">
          {shareToastMessage}
        </div>
      ) : null}
    </main>
  );
}
