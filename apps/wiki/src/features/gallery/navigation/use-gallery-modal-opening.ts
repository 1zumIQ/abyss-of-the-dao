'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { type VersionKey } from '@daoyuan/content/versioning';
import {
  normalizePortraitVariant,
  type PortraitVariant,
} from '@daoyuan/content/character/domain';
import { characterPath } from '@daoyuan/content/character/routes';
import { versionPath } from '@daoyuan/content/versioning';
import { useModalInteraction } from '@/features/modal/navigation/ModalInteractionProvider';
import { useRouteModalCoordinator } from '@/features/modal/navigation/RouteModalCoordinator';
import { resolveInterceptedModalRoute } from '@/features/modal/navigation/source-resolvers';
import { galleryPreferredPortraitVariant, galleryPortraitFor, type GalleryCharacter } from '@/features/gallery/gallery';
import type { PortraitPreferences } from '@/features/preferences/preferences';
import type { DecodedImageHandoff } from '@/shared/character/portrait';
import type { GalleryModalRouteScope } from "./gallery-modal-routes";

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

type UseGalleryModalOpeningInput = {
  version: VersionKey;
  filteredCharacters: readonly GalleryCharacter[];
  portraitPreferences: PortraitPreferences;
  galleryBackgroundSearch?: string;
};

function galleryPortraitVariantForCharacter(
  character: GalleryCharacter | undefined,
  portraitPreferences: PortraitPreferences,
): PortraitVariant | undefined {
  if (!character) return undefined;
  const variant = galleryPreferredPortraitVariant(character, portraitPreferences);
  return variant === 'male' ? undefined : variant;
}

function characterPathWithPortrait(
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
  const { openRouteModal, prefetchRouteModal } = useRouteModalCoordinator();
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
    (path: string) => resolveInterceptedModalRoute(path),
    [],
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

  // The detail callback is a memoized card prop; changing its identity during reorder
  // rerenders the grid. A committed ref keeps identity stable while reading fresh input.
  const latestOpeningInput = useRef({
    characterSequenceEntries,
    galleryModalRouteScope,
    portraitPreferences,
    version,
  });
  useBrowserLayoutEffect(() => {
    latestOpeningInput.current = {
      characterSequenceEntries,
      galleryModalRouteScope,
      portraitPreferences,
      version,
    };
  });

  const selectCharacter = useCallback((
    character: GalleryCharacter,
    imageHandoff?: DecodedImageHandoff,
  ) => {
    const {
      characterSequenceEntries,
      galleryModalRouteScope,
      portraitPreferences,
      version,
    } = latestOpeningInput.current;
    const portraitVariant = galleryPortraitVariantForCharacter(character, portraitPreferences);
    const portrait = galleryPortraitFor(character, portraitVariant);
    const path = characterPathWithPortrait(version, character, portraitVariant);
    const targetRoute = resolveGalleryRoute(path);
    openRouteModal({
      source: 'gallery',
      targetRoute,
      backgroundPath: `${versionPath(version)}${galleryModalRouteScope.backgroundSearch ?? ''}` as import('next').Route,
      context: {
        variant: 'gallery',
        backgroundSearch: galleryModalRouteScope.backgroundSearch,
        closeToPath: undefined,
        closeStrategy: undefined,
        characterSequenceVersion: version,
        characterSequenceEntries,
        shareLanding: undefined,
        resolveRoute: resolveGalleryRoute,
      },
      openingImage: portrait ? { portrait, handoff: imageHandoff } : undefined,
      targetName: character.name,
    });
  }, [openRouteModal, resolveGalleryRoute]);

  const buildCharacterRouteTarget = useCallback((character: GalleryCharacter) => {
    const portraitVariant = galleryPortraitVariantForCharacter(character, portraitPreferences);
    const path = characterPathWithPortrait(version, character, portraitVariant);
    return resolveGalleryRoute(path);
  }, [portraitPreferences, resolveGalleryRoute, version]);

  return {
    characterSequenceEntries,
    getGalleryModalRouteScope,
    selectCharacter,
    buildCharacterRouteTarget,
    prefetchCharacterRoute: prefetchRouteModal,
  };
}
