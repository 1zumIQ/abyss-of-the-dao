'use client';

import { useEffect } from 'react';
import { type VersionKey } from '@/modules/catalog/versioning';
import type { CharacterRecord } from '@/modules/catalog/character/domain';
import { versionPath } from '@/modules/catalog/versioning';
import {
  resolveScopedModalRoute,
  type ModalRouteScope,
} from '../../navigation/modalRouteTargets';
import { consumeShareModalPendingTarget } from '../../navigation/shareModalNavigation';
import type { ModalCharacterSequenceEntry } from '../modalCharacterSequence';
import { useRouteModalCoordinator } from '../RouteModalCoordinator';
import {
  modalOpeningPortraitAsset,
  portraitVariantFromPath,
} from './useGalleryModalOpening';

type GalleryModalRouteScope = Extract<ModalRouteScope, { kind: 'gallery' }>;

type UseSharePendingModalTargetInput = {
  version: VersionKey;
  characters: readonly CharacterRecord[];
  characterSequenceEntries: readonly ModalCharacterSequenceEntry[];
  getGalleryModalRouteScope: () => GalleryModalRouteScope;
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

export function useSharePendingModalTarget({
  version,
  characters,
  characterSequenceEntries,
  getGalleryModalRouteScope,
}: UseSharePendingModalTargetInput) {
  const { openRouteModal } = useRouteModalCoordinator();

  useEffect(() => {
    const pendingTarget = consumeShareModalPendingTarget();
    if (!pendingTarget) return;

    const modalRouteScope = getGalleryModalRouteScope();
    const targetRoute = resolveScopedModalRoute(pendingTarget, modalRouteScope);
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
  }, [characterSequenceEntries, characters, getGalleryModalRouteScope, openRouteModal, version]);
}
