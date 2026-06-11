import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { CharacterCard } from './components/CharacterCard';
const CharacterModal = lazy(() =>
  import('./components/CharacterModal').then((m) => ({ default: m.CharacterModal }))
);
import { FilterPanel, ImageVersionControl } from './components/FilterPanel';
import { EmptyState, ErrorState, LoadingState } from './components/StateViews';
import { loadCharacterData } from './data/loadCharacterData';
import { AFFILIATIONS, DEFAULT_IMAGE_VERSION, GENDERS, normalizeImageVersion, REALM_TIERS, WORLDS, type Affiliation, type CharacterData, type CharacterRecord, type Gender, type ImageVersion, type RealmTier, type World } from './domain/character';
import { filterCharacters } from './domain/filterCharacters';
import { normalizeDirectShareText, normalizeShareId, normalizeShareLandingPayload, type ShareLandingPayload } from './domain/share';
import { useLocalStorageState } from './hooks/useLocalStorage';

const FAVORITES_KEY = 'daoyuan_character_gallery_favorites';
const IMAGE_VERSION_KEY = 'daoyuan_character_gallery_image_version';
const SHARE_EXPIRED_PARAM = 'shareExpired';
const SHARE_EXPIRED_TOAST = '分享链接已过期';
let bootShareSearch: string | null = null;

type ShareLandingResolution = {
  payload: ShareLandingPayload | null;
  expired: boolean;
};

function sanitizeFavoriteList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.every((item): item is string => typeof item === 'string') ? value : value.filter((item): item is string => typeof item === 'string');
}

function sanitizeImageVersion(value: unknown): ImageVersion {
  return normalizeImageVersion(value) ?? DEFAULT_IMAGE_VERSION;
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
  const [storedImageVersion, setStoredImageVersion] = useLocalStorageState<unknown>(IMAGE_VERSION_KEY, DEFAULT_IMAGE_VERSION);
  const [selected, setSelected] = useState<CharacterRecord | null>(null);
  const [shareLanding, setShareLanding] = useState<ShareLandingPayload | null>(null);
  const [shareToastMessage, setShareToastMessage] = useState('');

  const favoriteList = useMemo(() => sanitizeFavoriteList(storedFavoriteList), [storedFavoriteList]);
  const imageVersion = useMemo(() => sanitizeImageVersion(storedImageVersion), [storedImageVersion]);
  const favoriteNames = useMemo(() => new Set(favoriteList), [favoriteList]);

  useEffect(() => {
    if (storedFavoriteList !== favoriteList) setStoredFavoriteList(favoriteList);
  }, [favoriteList, setStoredFavoriteList, storedFavoriteList]);

  useEffect(() => {
    if (storedImageVersion !== imageVersion) setStoredImageVersion(imageVersion);
  }, [imageVersion, setStoredImageVersion, storedImageVersion]);

  useEffect(() => {
    if (!shareToastMessage) return;

    const timeout = window.setTimeout(() => setShareToastMessage(''), 2400);
    return () => window.clearTimeout(timeout);
  }, [shareToastMessage]);

  useEffect(() => {
    let cancelled = false;
    const params = readBootShareParams();

    setError('');
    Promise.all([
      loadCharacterData(),
      resolveShareLandingPayload(params)
    ])
      .then(([nextData, landingResolution]) => {
        if (cancelled) return;

        const landingPayload = landingResolution.payload;
        const versionParam = normalizeImageVersion(params.get('version'));
        if (versionParam) {
          setStoredImageVersion(versionParam);
        }

        if (landingResolution.expired) {
          setShareToastMessage(SHARE_EXPIRED_TOAST);
        }

        if (landingPayload?.version) {
          setStoredImageVersion(landingPayload.version);
        }

        let charToSelect = null;
        let shareLandingToSet = null;

        if (landingPayload) {
          const char = nextData.characters.find((c) => c.name === landingPayload.name || c.aliases.includes(landingPayload.name));
          if (char) {
            charToSelect = char;
            if (hasVisibleShareContent(landingPayload)) {
              shareLandingToSet = { ...landingPayload, name: char.name };
            }
          }
        }

        setData(nextData);
        if (charToSelect) {
          setSelected(charToSelect);
        }
        if (shareLandingToSet) {
          setShareLanding(shareLandingToSet);
        }

        clearBootShareParams();
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : '人物数据加载失败');
      });
    return () => {
      cancelled = true;
    };
  }, []);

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
    setShareLanding(null);
    setSelected(character);
  }

  function closeModal() {
    setShareLanding(null);
    setSelected(null);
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

  if (error) return <ErrorState message={error} onRetry={retry} />;
  if (!data) return <LoadingState />;

  return (
    <main className="app-shell">
      <header className="page-header">
        <div className="page-header-copy">
          <h1>《道渊》人物小全</h1>
        </div>
        <div className="page-version-control">
          <ImageVersionControl imageVersion={imageVersion} onImageVersionChange={setStoredImageVersion} />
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
          imageVersion={imageVersion}
          onImageVersionChange={setStoredImageVersion}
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
                  imageVersion={imageVersion}
                  favorite={favoriteNames.has(character.name)}
                  onToggleFavorite={toggleFavorite}
                  onOpen={selectCharacter}
                />
              ))}
            </section>
          )}
        </div>
      </div>

      {selected ? (
        <Suspense fallback={null}>
          <CharacterModal
            character={selected}
            allCharacters={data.characters}
            filteredCharacters={filtered}
            imageVersion={imageVersion}
            favoriteNames={favoriteNames}
            onToggleFavorite={toggleFavorite}
            onClose={closeModal}
            onSelectCharacter={selectCharacter}
            shareLanding={shareLanding?.name === selected.name ? shareLanding : undefined}
          />
        </Suspense>
      ) : null}

      {shareToastMessage ? (
        <div role="status" className="share-toast">
          {shareToastMessage}
        </div>
      ) : null}
    </main>
  );
}
