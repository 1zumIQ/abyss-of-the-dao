'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { Route } from 'next';
import {
  normalizePortraitVariant,
  type PortraitVariant,
} from '@daoyuan/content/character/domain';
import { useModalInteraction } from '@/features/modal/navigation/ModalInteractionProvider';
import { useRouteModalCoordinator } from '@/features/modal/navigation/RouteModalCoordinator';
import { resolveRootSlotModalRoute } from '@/features/modal/navigation/source-resolvers';
import {
  galleryPreferredPortraitVariant,
  galleryPortraitFor,
  type GalleryCharacter,
  type GallerySource,
} from '@/features/gallery/gallery';
import { galleryCharacterPath, gallerySourcePath, gallerySourceVersion } from '@/features/gallery/gallery-source';
import type { PortraitPreferences } from '@/features/preferences/preferences';
import type { DecodedImageHandoff } from '@/shared/character/portrait';
import type { ModalCharacterSequenceEntry } from '@/features/modal/navigation/character-sequence';
import type { GalleryModalRouteScope } from "./gallery-modal-routes";

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

type UseGalleryModalOpeningInput = {
  source: GallerySource;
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
  source: GallerySource,
  character: Pick<GalleryCharacter, 'name' | 'entryId'>,
  portraitVariant: PortraitVariant | undefined,
): Route {
  const path = galleryCharacterPath(source, character);
  if (!portraitVariant) return path;
  const params = new URLSearchParams();
  params.set('portrait', portraitVariant);
  return `${path}?${params.toString()}` as Route;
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

const NO_SEQUENCE: readonly ModalCharacterSequenceEntry[] = [];

export function useGalleryModalOpening({
  source,
  filteredCharacters,
  portraitPreferences,
  galleryBackgroundSearch,
}: UseGalleryModalOpeningInput) {
  const { patchModalInteractionState } = useModalInteraction();
  const { openRouteModal, prefetchRouteModal } = useRouteModalCoordinator();
  // The Modal steps between a version's characters; Workshop entries have no sequence.
  const version = gallerySourceVersion(source) ?? undefined;
  const characterSequenceEntries = useMemo(() => (
    version === undefined
      ? NO_SEQUENCE
      : filteredCharacters.map((character) => ({ version, name: character.name }))
  ), [filteredCharacters, version]);
  const galleryModalRouteScope = useMemo<GalleryModalRouteScope>(() => ({
    backgroundSearch: galleryBackgroundSearch,
  }), [galleryBackgroundSearch]);
  const getGalleryModalRouteScope = useCallback(
    () => galleryModalRouteScope,
    [galleryModalRouteScope],
  );
  const resolveGalleryRoute = useCallback(
    (path: string) => resolveRootSlotModalRoute(path),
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
    source,
  });
  useBrowserLayoutEffect(() => {
    latestOpeningInput.current = {
      characterSequenceEntries,
      galleryModalRouteScope,
      portraitPreferences,
      source,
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
      source,
    } = latestOpeningInput.current;
    const portraitVariant = galleryPortraitVariantForCharacter(character, portraitPreferences);
    const portrait = galleryPortraitFor(character, portraitVariant);
    const path = characterPathWithPortrait(source, character, portraitVariant);
    const targetRoute = resolveGalleryRoute(path);
    openRouteModal({
      source: 'gallery',
      targetRoute,
      backgroundPath: `${gallerySourcePath(source)}${galleryModalRouteScope.backgroundSearch ?? ''}` as Route,
      context: {
        variant: 'gallery',
        backgroundSearch: galleryModalRouteScope.backgroundSearch,
        closeToPath: undefined,
        closeStrategy: undefined,
        characterSequenceVersion: gallerySourceVersion(source) ?? undefined,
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
    const path = characterPathWithPortrait(source, character, portraitVariant);
    return resolveGalleryRoute(path);
  }, [portraitPreferences, resolveGalleryRoute, source]);

  return {
    characterSequenceEntries,
    getGalleryModalRouteScope,
    selectCharacter,
    buildCharacterRouteTarget,
    prefetchCharacterRoute: prefetchRouteModal,
  };
}
