'use client';

import { useEffect } from 'react';
import { findCharacterByNameOrAlias } from '@daoyuan/content/character/domain';
import { decodeCharacterRouteName } from '@daoyuan/content/character/routes';
import { parseLoreEntrySlug } from '@daoyuan/content/lore/routes';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import type { GalleryCharacter, GallerySource } from '@/features/gallery/gallery';
import { gallerySourceVersion } from '@/features/gallery/gallery-source';
import { useRouteModalActions } from '@/features/modal/navigation/RouteModalCoordinator';
import { parseCanonicalModalRoute } from '@/features/modal/navigation/canonical-modal-route';
import { resolveRootSlotModalRoute } from '@/features/modal/navigation/source-resolvers';
import {
  modalOpeningPortraitAsset,
  portraitVariantFromPath,
  type GalleryModalOrigin,
} from "./use-gallery-modal-opening";

type UseSharePendingModalTargetInput = {
  /** A share landing opens its target over a version's gallery; the Workshop gallery opens none. */
  source: GallerySource;
  characters: readonly GalleryCharacter[];
  galleryModalOrigin: () => GalleryModalOrigin;
  consumePendingTarget: () => string | undefined;
};

type PendingModalTarget = {
  kind: WikiEntryKind;
  characterName?: string;
  loreTitle?: string;
};

// Non-canonical pending paths keep opening as a character route, without a
// name or portrait for the opening shell.
function pendingModalTargetFromPath(path: string): PendingModalTarget {
  const route = parseCanonicalModalRoute(path);
  if (route?.kind === 'lore') return { kind: 'lore', loreTitle: parseLoreEntrySlug(route.entry)?.title ?? decodeCharacterRouteName(route.entry) };
  return { kind: 'character', characterName: route ? decodeCharacterRouteName(route.name) : undefined };
}

export function useGalleryPendingModalTargetOpening({
  source,
  characters,
  galleryModalOrigin,
  consumePendingTarget,
}: UseSharePendingModalTargetInput) {
  const { openRouteModal } = useRouteModalActions();

  useEffect(() => {
    if (gallerySourceVersion(source) === null) return;
    const pendingTarget = consumePendingTarget();
    if (!pendingTarget) return;

    const { kind: targetKind, characterName, loreTitle } = pendingModalTargetFromPath(pendingTarget);
    const targetCharacter = characterName
      ? findCharacterByNameOrAlias(characters, characterName)
      : undefined;
    const pendingTargetPortrait = portraitVariantFromPath(pendingTarget);
    const pendingTargetAsset = modalOpeningPortraitAsset(targetCharacter, pendingTargetPortrait);

    openRouteModal({
      ...galleryModalOrigin(),
      targetRoute: resolveRootSlotModalRoute(pendingTarget),
      targetKind,
      openingImage: targetKind === 'character' && pendingTargetAsset
        ? { portrait: pendingTargetAsset }
        : undefined,
      targetName: targetKind === 'lore' ? loreTitle : characterName,
      facts: targetCharacter,
    });
  }, [characters, consumePendingTarget, galleryModalOrigin, openRouteModal, source]);
}
