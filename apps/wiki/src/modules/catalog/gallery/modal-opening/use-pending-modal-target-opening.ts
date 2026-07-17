'use client';

import { useCallback, useEffect } from 'react';
import { type VersionKey } from '@daoyuan/catalog/versioning';
import { versionPath } from '@daoyuan/catalog/versioning';
import type { ModalCharacterSequenceEntry } from '@/modules/catalog/modal/contracts';
import type { GalleryCharacter } from '@/modules/catalog/gallery/contracts';
import { useRouteModalCoordinator } from '@/modules/catalog/modal/client';
import {
  modalOpeningPortraitAsset,
  portraitVariantFromPath,
} from './use-gallery-modal-opening';
import {
  resolveGalleryModalRoute,
  type GalleryModalRouteScope,
} from './gallery-modal-routes';

type UseSharePendingModalTargetInput = {
  version: VersionKey;
  characters: readonly GalleryCharacter[];
  characterSequenceEntries: readonly ModalCharacterSequenceEntry[];
  getGalleryModalRouteScope: () => GalleryModalRouteScope;
  consumePendingTarget: () => string | undefined;
};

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

export function useGalleryPendingModalTargetOpening({
  version,
  characters,
  characterSequenceEntries,
  getGalleryModalRouteScope,
  consumePendingTarget,
}: UseSharePendingModalTargetInput) {
  const { openRouteModal } = useRouteModalCoordinator();
  const resolveGalleryRoute = useCallback(
    (path: string) => resolveGalleryModalRoute(path, getGalleryModalRouteScope()),
    [getGalleryModalRouteScope],
  );

  useEffect(() => {
    const pendingTarget = consumePendingTarget();
    if (!pendingTarget) return;

    const modalRouteScope = getGalleryModalRouteScope();
    const targetRoute = resolveGalleryRoute(pendingTarget);
    const targetKind = modalTargetKindFromPath(pendingTarget);
    const targetName = characterNameFromPath(pendingTarget);
    const targetLoreTitle = targetKind === 'lore' ? loreTitleFromPath(pendingTarget) : undefined;
    const targetCharacter = targetName
      ? characters.find((character) => character.name === targetName || character.aliases.includes(targetName))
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
        closeStrategy: undefined,
        characterSequenceVersion: version,
        characterSequenceEntries,
        shareLanding: undefined,
        resolveRoute: resolveGalleryRoute,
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
  }, [
    characterSequenceEntries,
    characters,
    consumePendingTarget,
    getGalleryModalRouteScope,
    openRouteModal,
    resolveGalleryRoute,
    version,
  ]);
}
