'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { type VersionKey } from '@daoyuan/catalog/versioning';
import {
  normalizePortraitVariant,
  type PortraitVariant,
} from '@daoyuan/catalog/character/domain';
import { characterPath } from '@daoyuan/catalog/character/routes';
import { versionPath } from '@daoyuan/catalog/versioning';
import { useModalInteraction } from '@/modules/catalog/modal/client';
import { useRouteModalCoordinator } from '@/modules/catalog/modal/client';
import {
  galleryPreferredPortraitVariant,
  galleryPortraitFor,
  type GalleryCharacter,
} from '@/modules/catalog/gallery/contracts';
import type { PortraitPreferences } from '@/modules/catalog/preferences/domain';
import type { DecodedImageHandoff } from '@/modules/catalog/character/contracts';
import {
  resolveGalleryModalRoute,
  type GalleryModalRouteScope,
} from './gallery-modal-routes';

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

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
    (path: string) => resolveGalleryModalRoute(path),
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

  // 打开详情的回调是 memo 卡片的 props:标识随列表变化会让重排那一次提交顺带重渲染
  // 整个已挂载网格。最新输入在提交后写入 ref,点击时读取——行为仍取最新值,标识稳定。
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
      label: `正在打开 ${character.name} 详情`,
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
