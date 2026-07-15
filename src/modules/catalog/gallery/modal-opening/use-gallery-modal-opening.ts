'use client';

import { useCallback, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { type VersionKey } from '@/modules/catalog/versioning';
import {
  characterPortraitAssetFor,
  hasFemalePortraitVariant,
  normalizePortraitVariant,
  type CharacterRecord,
  type PortraitVariant,
} from '@/modules/catalog/character/domain';
import { characterPath } from '@/modules/catalog/character/routes';
import { versionPath } from '@/modules/catalog/versioning';
import { prefetchFullModalRoute, prefetchModalRoute, prefetchModalThumbnail } from '@/modules/catalog/modal/client';
import { useModalInteraction } from '@/modules/catalog/modal/client';
import { useRouteModalCoordinator } from '@/modules/catalog/modal/client';
import type { CharacterPrefetchTrigger } from '@/modules/catalog/gallery/contracts';
import {
  resolveGalleryModalRoute,
  type GalleryModalRouteScope,
} from './gallery-modal-routes';

type UseGalleryModalOpeningInput = {
  version: VersionKey;
  filteredCharacters: readonly CharacterRecord[];
  defaultPortraitVariant: PortraitVariant;
  galleryBackgroundSearch?: string;
};

export function galleryPortraitVariantForCharacter(
  character: CharacterRecord | undefined,
  defaultPortraitVariant: PortraitVariant,
): PortraitVariant | undefined {
  if (!character) return undefined;
  return defaultPortraitVariant === 'female' && hasFemalePortraitVariant(character) ? 'female' : undefined;
}

export function characterPathWithPortrait(
  version: VersionKey,
  character: Pick<CharacterRecord, 'name'>,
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
  character: CharacterRecord | undefined,
  portraitVariant?: PortraitVariant,
) {
  return character ? characterPortraitAssetFor(character, portraitVariant) : undefined;
}

export function modalOpeningImageSize(
  character: CharacterRecord | undefined,
  portraitVariant?: PortraitVariant,
) {
  const asset = modalOpeningPortraitAsset(character, portraitVariant);
  return asset?.imageSize ?? asset?.imageThumbSize;
}

export function useGalleryModalOpening({
  version,
  filteredCharacters,
  defaultPortraitVariant,
  galleryBackgroundSearch,
}: UseGalleryModalOpeningInput) {
  const router = useRouter();
  const { patchModalInteractionState } = useModalInteraction();
  const { openRouteModal } = useRouteModalCoordinator();
  const characterSequenceEntries = useMemo(() => (
    filteredCharacters.map((character) => {
      const portraitVariant = galleryPortraitVariantForCharacter(character, defaultPortraitVariant);
      const asset = characterPortraitAssetFor(character, portraitVariant);
      return { version, name: character.name, imageThumb: asset.imageThumb ?? character.imageThumb };
    })
  ), [defaultPortraitVariant, filteredCharacters, version]);
  const galleryModalRouteScope = useMemo<GalleryModalRouteScope>(() => ({
    backgroundVersion: version,
    backgroundSearch: galleryBackgroundSearch,
  }), [galleryBackgroundSearch, version]);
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

  const selectCharacter = useCallback((character: CharacterRecord) => {
    const portraitVariant = galleryPortraitVariantForCharacter(character, defaultPortraitVariant);
    const portraitAsset = characterPortraitAssetFor(character, portraitVariant);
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
      imageThumb: portraitAsset.imageThumb ?? character.imageThumb,
      imageSize: modalOpeningImageSize(character, portraitVariant),
      label: `正在打开 ${character.name} 详情`,
    });
  }, [characterSequenceEntries, defaultPortraitVariant, getGalleryModalRouteScope, openRouteModal, resolveGalleryRoute, version]);

  const buildCharacterRouteTarget = useCallback((character: CharacterRecord) => {
    const portraitVariant = galleryPortraitVariantForCharacter(character, defaultPortraitVariant);
    const path = characterPathWithPortrait(version, character, portraitVariant);
    return resolveGalleryRoute(path);
  }, [defaultPortraitVariant, resolveGalleryRoute, version]);

  const prefetchCharacterRoute = useCallback((character: CharacterRecord, trigger: CharacterPrefetchTrigger = 'intent') => {
    const portraitVariant = galleryPortraitVariantForCharacter(character, defaultPortraitVariant);
    const asset = characterPortraitAssetFor(character, portraitVariant);
    prefetchModalThumbnail(asset.imageThumb ?? character.imageThumb);
    const targetHref = buildCharacterRouteTarget(character).href;
    if (trigger === 'viewport') {
      prefetchModalRoute(router, targetHref, { kind: 'auto' });
      return;
    }
    prefetchFullModalRoute(router, targetHref);
  }, [buildCharacterRouteTarget, defaultPortraitVariant, router]);

  return {
    characterSequenceEntries,
    getGalleryModalRouteScope,
    selectCharacter,
    buildCharacterRouteTarget,
    prefetchCharacterRoute,
  };
}
