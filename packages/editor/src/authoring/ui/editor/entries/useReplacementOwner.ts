'use client';
import { replacementOwnerVersion } from '@daoyuan/domain/mod-content/manifest';
import type { WorkshopEntryPatchTarget } from '@daoyuan/domain/entry-patch';
import type { Locale } from '@daoyuan/i18n/core';
import useSWR from 'swr';

import { listReplacementTargets } from '../../api/replacements';
import { authoringDataKeys } from '../../data-keys';
import { useRegistryTargetSearch } from '../data/relations-data';
import { targetLabel } from '../relations/CommonRelationShortcuts';
import { useDraftRelations } from './useDraftRelations';

/**
 * A replacement's owner: its published versions, highest first, and name from
 * the public directory, the Draft's declared dependency on it, and the version
 * a replacement opens at when nothing else pins one, the highest the
 * dependency admits, else the latest.
 */
export function useReplacementOwner(draftId: string, ownerId: string, locale: Locale) {
  const search = useRegistryTargetSearch(ownerId);
  const target = search.normalizedQuery === ownerId
    ? search.data?.find((candidate) => candidate.targetId === ownerId)
    : undefined;
  const label = target === undefined ? ownerId : targetLabel(target, locale);
  const versions = target?.availableVersions ?? [];
  const relations = useDraftRelations(draftId);
  const declaredRange = relations?.dependencies[ownerId];
  const baseline = replacementOwnerVersion(versions, declaredRange);
  return { versions, label, search, relations, declaredRange, baseline, defaultVersion: baseline ?? versions[0] ?? null };
}

/**
 * The display name of the entry a replacement targets at its owner's default
 * version, or null until it is known. Shares its reads with the replacement
 * picker and editor.
 */
export function useReplacementTargetName(
  draftId: string,
  target: WorkshopEntryPatchTarget,
  locale: Locale,
): string | null {
  const ownerId = target.packageId;
  const version = useReplacementOwner(draftId, ownerId, locale).defaultVersion;
  const targets = useSWR(
    version === null ? null : authoringDataKeys.replacementTargets(ownerId, version),
    () => listReplacementTargets(ownerId, version!),
    { revalidateOnFocus: false, revalidateOnReconnect: false },
  );
  return targets.data?.entries.find((entry) => entry.entryId === target.entryId)?.label ?? null;
}
