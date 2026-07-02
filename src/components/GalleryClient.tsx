'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { BookOpen, History } from 'lucide-react';
import { useQueryState, parseAsArrayOf, parseAsString, parseAsBoolean, debounce } from 'nuqs';
import { FilterPanel, VersionControl } from './FilterPanel';
import { EmptyState } from './StateViews';
import { GalleryLoadingState } from './LoadingViews';
import { VirtualizedCharacterGrid } from './VirtualizedCharacterGrid';
import {
  AFFILIATIONS,
  GENDERS,
  REALM_TIERS,
  WORLDS,
  characterPortraitAssetFor,
  hasFemalePortraitVariant,
  normalizePortraitVariant,
  type CharacterData,
  type CharacterRecord,
  type PortraitVariant,
} from '../domain/character';
import { characterPath, versionPath } from '../domain/characterRoute';
import { loreIndexPath } from '../domain/loreRoute';
import { filterCharacters } from '../domain/filterCharacters';
import { type VersionKey } from '../config/versions';
import { useUserPreferences } from './UserPreferencesProvider';
import { buildGalleryModalBackgroundSearch, resolveScopedModalRoute } from '../navigation/modalRouteTargets';
import { prefetchFullRoute, prefetchModalThumbnail } from '../navigation/prefetch';
import { useModalInteraction } from './ModalInteractionProvider';
import { useRouteModalCoordinator } from './RouteModalCoordinator';
import { consumeShareModalPendingTarget } from '../navigation/shareModalNavigation';
import { IntentPrefetchLink } from './IntentPrefetchLink';

interface GalleryClientProps {
  initialData: CharacterData;
  initialVersion: VersionKey;
  initialShareToastMessage?: string;
}

function useQueryStateSet<T extends string>(
  key: string,
  defaultValue: readonly T[]
) {
  const [arrayValue, setArrayValue] = useQueryState(
    key,
    parseAsArrayOf(parseAsString)
      .withDefault(defaultValue as T[])
      .withOptions({ history: 'replace', shallow: true })
  );

  const setValue = useMemo(() => new Set(arrayValue as T[]), [arrayValue]);

  const setSet = useCallback(
    (newValue: Set<T> | ((prev: Set<T>) => Set<T>)) => {
      void setArrayValue((prevArray) => {
        const prevSet = new Set(prevArray as T[]);
        const nextSet = typeof newValue === 'function' ? newValue(prevSet) : newValue;

        const isDefault =
          nextSet.size === defaultValue.length &&
          defaultValue.every((val) => nextSet.has(val));

        if (isDefault) {
          return null;
        }
        return Array.from(nextSet);
      });
    },
    [setArrayValue, defaultValue]
  );

  return [setValue, setSet] as const;
}

function canReadGallerySearchFromPath(currentPath: string, version: VersionKey): boolean {
  const galleryPath = versionPath(version);
  return currentPath === galleryPath || currentPath.startsWith(`${galleryPath}/modal/`);
}

function readPreservedSearchString(params: URLSearchParams | null, key: string): string | undefined {
  if (!params?.has(key)) return undefined;
  return params.get(key) ?? '';
}

function readPreservedSearchSet<T extends string>(
  params: URLSearchParams | null,
  key: string,
  allowedValues: readonly T[],
): Set<T> | undefined {
  if (!params?.has(key)) return undefined;

  const allowed = new Set<string>(allowedValues);
  return new Set(params.getAll(key)
    .flatMap((value) => value.split(','))
    .filter((value): value is T => allowed.has(value)));
}

function readPreservedSearchBoolean(params: URLSearchParams | null, key: string): boolean | undefined {
  if (!params?.has(key)) return undefined;
  return params.get(key) === 'true';
}

function characterNameFromPath(path: string): string | undefined {
  const match = /^\/[^/?#]+\/characters\/([^/?#]+)/.exec(path);
  if (!match) return undefined;

  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function loreTitleFromPath(path: string): string | undefined {
  const match = /^\/[^/?#]+\/lore\/[^/?#]+\/([^/?#]+)/.exec(path);
  if (!match) return undefined;

  const rawSlug = (() => {
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return match[1];
    }
  })();
  const separatorIndex = rawSlug.indexOf('-');
  return separatorIndex > 0 ? rawSlug.slice(separatorIndex + 1) : rawSlug;
}

function modalTargetKindFromPath(path: string): 'character' | 'lore' {
  return /^\/[^/?#]+\/lore\/[^/?#]+\/[^/?#]+/.test(path) ? 'lore' : 'character';
}

function galleryPortraitVariantForCharacter(character: CharacterRecord | undefined, defaultPortraitVariant: PortraitVariant): PortraitVariant | undefined {
  if (!character) return undefined;
  return defaultPortraitVariant === 'female' && hasFemalePortraitVariant(character) ? 'female' : undefined;
}

function characterPathWithPortrait(version: VersionKey, character: CharacterRecord, portraitVariant: PortraitVariant | undefined): import('next').Route {
  const path = characterPath(version, character.name);
  if (!portraitVariant) return path as import('next').Route;
  const params = new URLSearchParams();
  params.set('portrait', portraitVariant);
  return `${path}?${params.toString()}` as import('next').Route;
}

function portraitVariantFromPath(path: string): PortraitVariant | undefined {
  const queryIndex = path.indexOf('?');
  if (queryIndex === -1) return undefined;
  const hashIndex = path.indexOf('#', queryIndex);
  const search = path.slice(queryIndex + 1, hashIndex === -1 ? undefined : hashIndex);
  return normalizePortraitVariant(new URLSearchParams(search).get('portrait'));
}

function modalOpeningPortraitAsset(character: CharacterRecord | undefined, portraitVariant?: PortraitVariant) {
  return character ? characterPortraitAssetFor(character, portraitVariant) : undefined;
}

function modalOpeningImageSize(character: CharacterRecord | undefined, portraitVariant?: PortraitVariant) {
  const asset = modalOpeningPortraitAsset(character, portraitVariant);
  return asset?.imageSize ?? asset?.imageThumbSize;
}

export function GalleryClient({ initialData, initialVersion, initialShareToastMessage }: GalleryClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentSearch = searchParams.toString();
  const fromHome = searchParams.get('fromHome');
  const { state: modalInteraction, patchModalInteractionState } = useModalInteraction();
  const { openRouteModal } = useRouteModalCoordinator();
  const {
    favoriteNames,
    toggleFavorite,
    defaultVersion,
    defaultPortraitVariant,
    isVersionHydrated,
    setDefaultVersion,
    setDefaultPortraitVariant,
  } = useUserPreferences();
  const [query, setQuery] = useQueryState('q', {
    defaultValue: '',
    history: 'replace',
    shallow: false,
    limitUrlUpdates: debounce(300),
  });
  const [genders, setGenders] = useQueryStateSet('gender', GENDERS);
  const [worlds, setWorlds] = useQueryStateSet('world', WORLDS);
  const [realms, setRealms] = useQueryStateSet('realm', REALM_TIERS);
  const [affiliations, setAffiliations] = useQueryStateSet('affiliation', AFFILIATIONS);
  const [favoritesOnly, setFavoritesOnly] = useQueryState(
    'favorites',
    parseAsBoolean.withDefault(false).withOptions({ history: 'replace', shallow: true })
  );
  const [shareToastMessage, setShareToastMessage] = useState(initialShareToastMessage ?? '');
  const version = initialVersion;
  const data = initialData;
  const canReadCurrentGallerySearch = canReadGallerySearchFromPath(pathname, version);
  const galleryBackgroundSearch = useMemo(() => (
    canReadCurrentGallerySearch
      ? buildGalleryModalBackgroundSearch(currentSearch ? `?${currentSearch}` : undefined)
      : modalInteraction.backgroundSearch
  ), [canReadCurrentGallerySearch, currentSearch, modalInteraction.backgroundSearch]);
  const preservedBackgroundSearchParams = useMemo(() => {
    if (modalInteraction.variant !== 'gallery') return null;
    if (canReadCurrentGallerySearch) return null;
    if (!galleryBackgroundSearch) return null;
    return new URLSearchParams(galleryBackgroundSearch);
  }, [canReadCurrentGallerySearch, galleryBackgroundSearch, modalInteraction.variant]);
  const preservedFilters = useMemo(() => ({
    query: readPreservedSearchString(preservedBackgroundSearchParams, 'q'),
    genders: readPreservedSearchSet(preservedBackgroundSearchParams, 'gender', GENDERS),
    worlds: readPreservedSearchSet(preservedBackgroundSearchParams, 'world', WORLDS),
    realms: readPreservedSearchSet(preservedBackgroundSearchParams, 'realm', REALM_TIERS),
    affiliations: readPreservedSearchSet(preservedBackgroundSearchParams, 'affiliation', AFFILIATIONS),
    favoritesOnly: readPreservedSearchBoolean(preservedBackgroundSearchParams, 'favorites'),
  }), [preservedBackgroundSearchParams]);
  const effectiveQuery = preservedFilters.query ?? query;
  const effectiveGenders = preservedFilters.genders ?? genders;
  const effectiveWorlds = preservedFilters.worlds ?? worlds;
  const effectiveRealms = preservedFilters.realms ?? realms;
  const effectiveAffiliations = preservedFilters.affiliations ?? affiliations;
  const effectiveFavoritesOnly = preservedFilters.favoritesOnly ?? favoritesOnly;

  useEffect(() => {
    if (fromHome === 'true') {
      const params = new URLSearchParams(window.location.search);
      params.delete('fromHome');
      const search = params.toString();

      if (defaultVersion !== version) {
        const path = versionPath(defaultVersion);
        router.replace(search ? `${path}?${search}` : path);
      } else {
        const cleanPath = `${window.location.pathname}${search ? `?${search}` : ''}`;
        window.history.replaceState(null, '', cleanPath);
      }
    }
  }, [fromHome, defaultVersion, version, router]);

  useEffect(() => {
    if (!shareToastMessage) return;

    const timeout = window.setTimeout(() => setShareToastMessage(''), 2400);
    return () => window.clearTimeout(timeout);
  }, [shareToastMessage]);

  const filtered = useMemo(() => {
    return filterCharacters(data.characters, {
      query: effectiveQuery,
      genders: effectiveGenders,
      worlds: effectiveWorlds,
      realms: effectiveRealms,
      affiliations: effectiveAffiliations,
      favoritesOnly: effectiveFavoritesOnly,
      favoriteNames,
    });
  }, [data, effectiveAffiliations, effectiveFavoritesOnly, effectiveGenders, effectiveQuery, effectiveRealms, effectiveWorlds, favoriteNames]);

  const hasPortraitVariants = useMemo(() => data.characters.some(hasFemalePortraitVariant), [data.characters]);
  const modalNavigationEntries = useMemo(() => (
    filtered.map((character) => {
      const portraitVariant = galleryPortraitVariantForCharacter(character, defaultPortraitVariant);
      const asset = characterPortraitAssetFor(character, portraitVariant);
      return { version, name: character.name, imageThumb: asset.imageThumb ?? character.imageThumb };
    })
  ), [defaultPortraitVariant, filtered, version]);
  const getGalleryModalRouteScope = useCallback(() => ({
    kind: 'gallery',
    backgroundVersion: version,
    backgroundSearch: galleryBackgroundSearch,
  } as const), [galleryBackgroundSearch, version]);

  useEffect(() => {
    patchModalInteractionState((previous) => ({
      variant: 'gallery',
      backgroundSearch: previous.shareLanding
        ? previous.backgroundSearch
        : galleryBackgroundSearch,
      navigationVersion: previous.shareLanding ? previous.navigationVersion : version,
      navigationEntries: previous.shareLanding ? previous.navigationEntries : modalNavigationEntries,
      closeToPath: previous.variant === 'gallery' ? previous.closeToPath : undefined,
    }));
  }, [galleryBackgroundSearch, modalNavigationEntries, patchModalInteractionState, version]);

  useEffect(() => {
    const pendingTarget = consumeShareModalPendingTarget();
    if (!pendingTarget) return;

    const modalRouteScope = getGalleryModalRouteScope();
    const targetRoute = resolveScopedModalRoute(pendingTarget, modalRouteScope);
    const targetKind = modalTargetKindFromPath(pendingTarget);
    const targetName = characterNameFromPath(pendingTarget);
    const targetLoreTitle = targetKind === 'lore' ? loreTitleFromPath(pendingTarget) : undefined;
    const targetCharacter = targetName
      ? data.characters.find((character) => character.name === targetName || character.aliases.includes(targetName))
      : undefined;
    const pendingTargetPortrait = portraitVariantFromPath(pendingTarget);
    const pendingTargetAsset = modalOpeningPortraitAsset(targetCharacter, pendingTargetPortrait);

    openRouteModal({
      source: 'share',
      targetRoute,
      targetKind,
      backgroundPath: `${versionPath(version)}${modalRouteScope.backgroundSearch ?? ''}` as import('next').Route,
      context: {
        variant: 'gallery',
        backgroundSearch: modalRouteScope.backgroundSearch,
        closeToPath: undefined,
        navigationVersion: version,
        navigationEntries: modalNavigationEntries,
        shareLanding: undefined,
      },
      imageThumb: targetKind === 'character'
        ? pendingTargetAsset?.imageThumb ?? targetCharacter?.imageThumb
        : undefined,
      imageSize: targetKind === 'character'
        ? pendingTargetAsset?.imageSize ?? pendingTargetAsset?.imageThumbSize
        : undefined,
      label: targetKind === 'lore'
        ? (targetLoreTitle ? `正在打开 ${targetLoreTitle}` : '正在打开设定词条')
        : (targetName ? `正在打开 ${targetName} 详情` : '正在打开人物详情'),
    });
  }, [data.characters, getGalleryModalRouteScope, modalNavigationEntries, openRouteModal, version]);

  const selectCharacter = useCallback((character: CharacterRecord) => {
    const portraitVariant = galleryPortraitVariantForCharacter(character, defaultPortraitVariant);
    const portraitAsset = characterPortraitAssetFor(character, portraitVariant);
    const path = characterPathWithPortrait(version, character, portraitVariant);
    const modalRouteScope = getGalleryModalRouteScope();
    const targetRoute = resolveScopedModalRoute(path, modalRouteScope);
    openRouteModal({
      source: 'gallery',
      targetRoute,
      backgroundPath: `${versionPath(version)}${modalRouteScope.backgroundSearch ?? ''}` as import('next').Route,
      context: {
        variant: 'gallery',
        backgroundSearch: modalRouteScope.backgroundSearch,
        closeToPath: undefined,
        navigationVersion: version,
        navigationEntries: modalNavigationEntries,
        shareLanding: undefined,
      },
      imageThumb: portraitAsset.imageThumb ?? character.imageThumb,
      imageSize: modalOpeningImageSize(character, portraitVariant),
      label: `正在打开 ${character.name} 详情`,
    });
  }, [defaultPortraitVariant, getGalleryModalRouteScope, modalNavigationEntries, openRouteModal, version]);

  const buildCharacterRouteTarget = useCallback((character: CharacterRecord) => {
    const portraitVariant = galleryPortraitVariantForCharacter(character, defaultPortraitVariant);
    const path = characterPathWithPortrait(version, character, portraitVariant);
    return resolveScopedModalRoute(path, getGalleryModalRouteScope());
  }, [defaultPortraitVariant, getGalleryModalRouteScope, version]);

  const prefetchCharacterRoute = useCallback((character: CharacterRecord) => {
    const portraitVariant = galleryPortraitVariantForCharacter(character, defaultPortraitVariant);
    const asset = characterPortraitAssetFor(character, portraitVariant);
    prefetchModalThumbnail(asset.imageThumb ?? character.imageThumb);
    prefetchFullRoute(router, buildCharacterRouteTarget(character).href);
  }, [buildCharacterRouteTarget, defaultPortraitVariant, router]);

  const resetFilters = useCallback(() => {
    setQuery('');
    setGenders(new Set(GENDERS));
    setWorlds(new Set(WORLDS));
    setRealms(new Set(REALM_TIERS));
    setAffiliations(new Set(AFFILIATIONS));
    setFavoritesOnly(false);
  }, [setQuery, setGenders, setWorlds, setRealms, setAffiliations, setFavoritesOnly]);

  const changeVersion = useCallback((nextVersion: VersionKey) => {
    if (nextVersion === version) return;
    setDefaultVersion(nextVersion);
    router.push(versionPath(nextVersion));
  }, [router, setDefaultVersion, version]);

  if (fromHome === 'true' && (!isVersionHydrated || defaultVersion !== version)) {
    return <GalleryLoadingState />;
  }

  return (
    <main className="l-app-shell">
      <header className="c-page-header">
        <div className="c-page-header__copy">
          <h1>《道渊》人物小全</h1>
        </div>
        <div className="c-page-header__version-control">
          <IntentPrefetchLink href={loreIndexPath(version) as import('next').Route} className="c-page-header__utility-link" title="设定集" aria-label="设定集">
            <BookOpen className="h-4.5 w-4.5" />
          </IntentPrefetchLink>
          <IntentPrefetchLink href="/changelog" className="c-page-header__utility-link" title="更新日志" aria-label="更新日志">
            <History className="h-4.5 w-4.5" />
          </IntentPrefetchLink>
          <div className="c-page-header__version-select-wrapper">
            <VersionControl version={version} onVersionChange={changeVersion} />
          </div>
        </div>
      </header>

      <div className="l-content-layout">
        <FilterPanel
          query={effectiveQuery}
          onQueryChange={setQuery}
          genders={effectiveGenders}
          onGendersChange={setGenders}
          worlds={effectiveWorlds}
          onWorldsChange={setWorlds}
          realms={effectiveRealms}
          onRealmsChange={setRealms}
          affiliations={effectiveAffiliations}
          onAffiliationsChange={setAffiliations}
          favoritesOnly={effectiveFavoritesOnly}
          onFavoritesOnlyChange={setFavoritesOnly}
          defaultPortraitVariant={defaultPortraitVariant}
          onDefaultPortraitVariantChange={setDefaultPortraitVariant}
          hasPortraitVariants={hasPortraitVariants}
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
            <VirtualizedCharacterGrid
              characters={filtered}
              version={version}
              favoriteNames={favoriteNames}
              onToggleFavorite={toggleFavorite}
              onOpen={selectCharacter}
              onPrefetch={prefetchCharacterRoute}
              portraitVariant={defaultPortraitVariant}
              getRouteTarget={buildCharacterRouteTarget}
            />
          )}
        </div>
      </div>

      {shareToastMessage ? (
        <div role="status" className="c-share-toast">
          {shareToastMessage}
        </div>
      ) : null}
    </main>
  );
}
