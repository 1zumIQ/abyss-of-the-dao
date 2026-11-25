'use client';

import { useCallback, useEffect } from 'react';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import type { ModalCharacterSequenceEntry } from '@/features/modal/navigation/character-sequence';
import type { GalleryCharacter, GallerySource } from '@/features/gallery/gallery';
import { gallerySourcePath, gallerySourceVersion } from '@/features/gallery/gallery-source';
import { useRouteModalActions } from '@/features/modal/navigation/RouteModalCoordinator';
import { parseCanonicalModalRoute } from '@/features/modal/navigation/canonical-modal-route';
import { resolveRootSlotModalRoute } from '@/features/modal/navigation/source-resolvers';
import {
  modalOpeningPortraitAsset,
  portraitVariantFromPath,
} from "./use-gallery-modal-opening";
import type { GalleryModalRouteScope } from "./gallery-modal-routes";

type UseSharePendingModalTargetInput = {
  /** A share landing opens its target over a version's gallery; the Workshop gallery opens none. */
  source: GallerySource;
  characters: readonly GalleryCharacter[];
  characterSequenceEntries: readonly ModalCharacterSequenceEntry[];
  getGalleryModalRouteScope: () => GalleryModalRouteScope;
  consumePendingTarget: () => string | undefined;
};

function decodeRouteSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function loreTitleFromEntrySlug(entry: string): string {
  const slug = decodeRouteSegment(entry);
  const separatorIndex = slug.indexOf('-');
  return separatorIndex > 0 ? slug.slice(separatorIndex + 1) : slug;
}

type PendingModalTarget = {
  kind: WikiEntryKind;
  characterName?: string;
  loreTitle?: string;
};

// Non-canonical pending paths keep opening as a character route, without a
// name or portrait for the opening shell.
function pendingModalTargetFromPath(path: string): PendingModalTarget {
  const route = parseCanonicalModalRoute(path);
  if (route?.kind === 'lore') return { kind: 'lore', loreTitle: loreTitleFromEntrySlug(route.entry) };
  return { kind: 'character', characterName: route ? decodeRouteSegment(route.name) : undefined };
}

export function useGalleryPendingModalTargetOpening({
  source,
  characters,
  characterSequenceEntries,
  getGalleryModalRouteScope,
  consumePendingTarget,
}: UseSharePendingModalTargetInput) {
  const { openRouteModal } = useRouteModalActions();
  const resolveGalleryRoute = useCallback(
    (path: string) => resolveRootSlotModalRoute(path),
    [],
  );

  useEffect(() => {
    const version = gallerySourceVersion(source);
    if (version === null) return;
    const pendingTarget = consumePendingTarget();
    if (!pendingTarget) return;

    const modalRouteScope = getGalleryModalRouteScope();
    const targetRoute = resolveGalleryRoute(pendingTarget);
    const { kind: targetKind, characterName, loreTitle } = pendingModalTargetFromPath(pendingTarget);
    // A name outranks another character's alias, so the opening shell shows the target's own portrait and facts.
    const targetCharacter = characterName
      ? characters.find((character) => character.name === characterName)
        ?? characters.find((character) => character.aliases.includes(characterName))
      : undefined;
    const pendingTargetPortrait = portraitVariantFromPath(pendingTarget);
    const pendingTargetAsset = modalOpeningPortraitAsset(targetCharacter, pendingTargetPortrait);

    openRouteModal({
      source: 'share',
      targetRoute,
      targetKind,
      backgroundPath: `${gallerySourcePath(source)}${modalRouteScope.backgroundSearch ?? ''}` as import('next').Route,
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
      openingImage: targetKind === 'character' && pendingTargetAsset
        ? { portrait: pendingTargetAsset }
        : undefined,
      targetName: targetKind === 'lore' ? loreTitle : characterName,
      facts: targetCharacter,
    });
  }, [characterSequenceEntries, characters, consumePendingTarget, getGalleryModalRouteScope, openRouteModal, resolveGalleryRoute, source]);
}
