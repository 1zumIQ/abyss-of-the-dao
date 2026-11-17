'use client';

import { useEffect, useMemo } from 'react';
import { publicWikiRoute } from '@/shared/routing/public-route';
import { useModalInteractionActions } from '@/features/modal/navigation/ModalInteractionProvider';
import { resolveRootSlotModalRoute } from '@/features/modal/navigation/source-resolvers';
import type { ModalCharacterSequenceEntry } from '@/features/modal/navigation/character-sequence';
import {
  PUBLISHED_VERSION_KEYS,
  type VersionKey,
} from '@daoyuan/content/versioning';
import { getPreviousChangelogVersion, type ChangelogItem } from '../_lib/changelog-item';

function addCharacterSequenceEntry(
  entries: ModalCharacterSequenceEntry[],
  seen: Set<string>,
  version: VersionKey | undefined,
  character: { name: string } | undefined,
) {
  if (!version || !character) return;
  const name = character.name.trim();
  if (!name) return;

  const key = `${version}\0${name}`;
  if (seen.has(key)) return;

  seen.add(key);
  entries.push({ version, name });
}

function buildCharacterSequenceEntries(items: ChangelogItem[]): ModalCharacterSequenceEntry[] {
  const entries: ModalCharacterSequenceEntry[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    const version = PUBLISHED_VERSION_KEYS.includes(item.version as VersionKey)
      ? item.version as VersionKey
      : undefined;
    const previousVersion = version ? getPreviousChangelogVersion(version) : undefined;

    for (const character of item.added) {
      addCharacterSequenceEntry(entries, seen, version, character);
    }

    for (const character of item.removed) {
      addCharacterSequenceEntry(entries, seen, previousVersion, character);
    }

    for (const character of item.updated) {
      addCharacterSequenceEntry(entries, seen, version, character);
    }
  }

  return entries;
}

export function ChangelogModalNavigationState({ items }: { items: ChangelogItem[] }) {
  const { patchModalInteractionState } = useModalInteractionActions();
  const characterSequenceEntries = useMemo(() => buildCharacterSequenceEntries(items), [items]);

  useEffect(() => {
    patchModalInteractionState({
      variant: 'changelog',
      backgroundSearch: undefined,
      closeToPath: publicWikiRoute('/changelog'),
      closeStrategy: 'history-first',
      characterSequenceEntries,
      characterSequenceVersion: undefined,
      shareLanding: undefined,
      resolveRoute: resolveRootSlotModalRoute,
    });
  }, [characterSequenceEntries, patchModalInteractionState]);

  return null;
}
