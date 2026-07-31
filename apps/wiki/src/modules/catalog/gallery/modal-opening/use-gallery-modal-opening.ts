'use client';

import { useCallback, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { type VersionKey } from '@daoyuan/catalog/versioning';
import {
  normalizePortraitVariant,
  type PortraitVariant,
} from '@daoyuan/catalog/character/domain';
import { characterPath } from '@daoyuan/catalog/character/routes';
import { versionPath } from '@daoyuan/catalog/versioning';
import { useModalInteraction } from '@/modules/catalog/modal/client';
import { useRouteModalCoordinator } from '@/modules/catalog/modal/client';
import { prefetchFullModalRoute } from '@/modules/catalog/modal/client';
import {
  galleryPreferredPortraitVariant,
  galleryPortraitFor,
  type GalleryCharacter,
} from '@/modules/catalog/gallery/contracts';
import type { PortraitPreferences } from '@/modules/catalog/preferences/domain';
import {
  resolveGalleryModalRoute,
  type GalleryModalRouteScope,
} from './gallery-modal-routes';

type UseGalleryModalOpeningInput = {
  version: VersionKey;
  filteredCharacters: readonly GalleryCharacter[];
  portraitPreferences: PortraitPreferences;
  galleryBackgroundSearch?: string;
};

export function galleryPortraitVariantForCharacter(
  character: GalleryCharacter | undefined,
  portraitPreferences: PortraitPreferences,
): PortraitVariant | undefined {
  if (!character) return undefined;
  const variant = galleryPreferredPortraitVariant(character, portraitPreferences);
  return variant === 'male' ? undefined : variant;
}

export function characterPathWithPortrait(
  version: VersionKey,
  character: Pick<GalleryCharacter, 'name'>,
  portraitVariant: PortraitVariant | undefined,
): import('next').Route {
  const path = characterPath(version, character.name);
  if (!portraitVariant) return path as import('next').Route;
  const params = new URLSearchParams();
  params.set('portrait', portraitVariant);
  return `${path}?${params.toString()}` as import('next').Route;
}

export function portraitVariantFromPath(path: string): PortraitVariant | undefined {
  const queryIndex = path.indexOf('?');
  if (queryIndex === -1) return undefined;
  const hashIndex = path.indexOf('#', queryIndex);
  const search = path.slice(queryIndex + 1, hashIndex === -1 ? undefined : hashIndex);
  return normalizePortraitVariant(new URLSearchParams(search).get('portrait'));
}

export function modalOpeningPortraitAsset(
  character: GalleryCharacter | undefined,
  portraitVariant?: PortraitVariant,
) {
  return character ? galleryPortraitFor(character, portraitVariant) : undefined;
}

export function useGalleryModalOpening({
  version,
  filteredCharacters,
  portraitPreferences,
  galleryBackgroundSearch,
}: UseGalleryModalOpeningInput) {
  const { patchModalInteractionState } = useModalInteraction();
  const { openRouteModal } = useRouteModalCoordinator();
  const router = useRouter();
  const characterSequenceEntries = useMemo(() => (
    filteredCharacters.map((character) => ({ version, name: character.name }))
  ), [filteredCharacters, version]);
  const galleryModalRouteScope = useMemo<GalleryModalRouteScope>(() => ({
    backgroundSearch: galleryBackgroundSearch,
  }), [galleryBackgroundSearch]);
  const getGalleryModalRouteScope = useCallback(
    () => galleryModalRouteScope,
    [galleryModalRouteScope],
  );
  const resolveGalleryRoute = useCallback(
    (path: string) => resolveGalleryModalRoute(path, galleryModalRouteScope),
    [galleryModalRouteScope],
  );

  useEffect(() => {
    patchModalInteractionState((previous) => ({
      variant: 'gallery',
      backgroundSearch: previous.shareLanding
        ? previous.backgroundSearch
        : galleryBackgroundSearch,
      characterSequenceVersion: previous.shareLanding ? previous.characterSequenceVersion : version,
      characterSequenceEntries: previous.shareLanding ? previous.characterSequenceEntries : characterSequenceEntries,
      closeToPath: previous.variant === 'gallery' ? previous.closeToPath : undefined,
      closeStrategy: previous.shareLanding ? previous.closeStrategy : undefined,
      resolveRoute: previous.shareLanding ? previous.resolveRoute : resolveGalleryRoute,
    }));

    return () => {
      patchModalInteractionState((previous) => (
        previous.resolveRoute === resolveGalleryRoute
          ? { resolveRoute: undefined }
          : {}
      ));
    };
  }, [characterSequenceEntries, galleryBackgroundSearch, patchModalInteractionState, resolveGalleryRoute, version]);

  const selectCharacter = useCallback((character: GalleryCharacter) => {
    const portraitVariant = galleryPortraitVariantForCharacter(character, portraitPreferences);
    const portrait = galleryPortraitFor(character, portraitVariant);
    const path = characterPathWithPortrait(version, character, portraitVariant);
    const modalRouteScope = getGalleryModalRouteScope();
    const targetRoute = resolveGalleryRoute(path);
    openRouteModal({
      source: 'gallery',
      targetRoute,
      backgroundPath: `${versionPath(version)}${modalRouteScope.backgroundSearch ?? ''}` as import('next').Route,
      context: {
        variant: 'gallery',
        backgroundSearch: modalRouteScope.backgroundSearch,
        closeToPath: undefined,
        closeStrategy: undefined,
        characterSequenceVersion: version,
        characterSequenceEntries,
        shareLanding: undefined,
        resolveRoute: resolveGalleryRoute,
      },
      portrait,
      label: `正在打开 ${character.name} 详情`,
    });
  }, [characterSequenceEntries, getGalleryModalRouteScope, openRouteModal, portraitPreferences, resolveGalleryRoute, version]);

  const buildCharacterRouteTarget = useCallback((character: GalleryCharacter) => {
    const portraitVariant = galleryPortraitVariantForCharacter(character, portraitPreferences);
    const path = characterPathWithPortrait(version, character, portraitVariant);
    return resolveGalleryRoute(path);
  }, [portraitPreferences, resolveGalleryRoute, version]);

  // Warm the modal route on hover/focus/touch intent so opening a card reuses
  // the prefetched payload instead of falling back to the loading state.
  const prefetchCharacterModal = useCallback((character: GalleryCharacter) => {
    prefetchFullModalRoute(router, buildCharacterRouteTarget(character).href);
  }, [buildCharacterRouteTarget, router]);

  return {
    characterSequenceEntries,
    getGalleryModalRouteScope,
    selectCharacter,
    buildCharacterRouteTarget,
    prefetchCharacterModal,
  };
}
