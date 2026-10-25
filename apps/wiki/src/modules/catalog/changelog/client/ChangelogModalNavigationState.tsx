'use client';

import { useEffect, useMemo } from 'react';
import { publicWikiRoute } from '@/platform/navigation/public-route';
import { resolveChangelogModalRoute } from '@/modules/catalog/changelog/modal-opening';
import { useModalInteraction } from '@/modules/catalog/modal/client';
import type { ModalCharacterSequenceEntry } from '@/modules/catalog/modal/contracts';
import {
  PUBLISHED_VERSION_KEYS,
  type VersionKey,
} from '@daoyuan/content/versioning';
import {
  getPreviousChangelogVersion,
  type ChangelogItem,
} from '../internal/changelog-item';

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
  const { patchModalInteractionState } = useModalInteraction();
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
      resolveRoute: resolveChangelogModalRoute,
    });
  }, [characterSequenceEntries, patchModalInteractionState]);

  return null;
}
