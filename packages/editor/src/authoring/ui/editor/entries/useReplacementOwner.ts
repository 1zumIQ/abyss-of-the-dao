'use client';
import { replacementOwnerVersion } from '@daoyuan/domain/mod-content/manifest';
import type { WorkshopEntryPatchTarget } from '@daoyuan/domain/entry-patch';
import type { Locale } from '@daoyuan/i18n/core';
import useSWR from 'swr';

import { listReplacementTargets } from '../../api/replacements';
import { authoringDataKeys } from '../../data-keys';
import { targetLabel, useRelationTarget } from '../relations/CommonRelationShortcuts';
import { useDraftRelations } from './useDraftRelations';

/**
 * A replacement's owner: its published versions, highest first, and name from
 * the public directory, the Draft's declared dependency on it, and the version
 * a replacement opens at when nothing else pins one, the highest the
 * dependency admits, else the latest.
 */
export function useReplacementOwner(draftId: string, ownerId: string, locale: Locale) {
  const { search, target } = useRelationTarget(ownerId);
  const label = target === undefined ? ownerId : targetLabel(target, locale);
  const versions = target?.availableVersions ?? [];
  const declarations = useDraftRelations(draftId);
  const { relations, lastRelations } = declarations;
  const declaredRange = relations?.dependencies[ownerId];
  const baseline = replacementOwnerVersion(versions, declaredRange);
  // Every save and window focus reads the declarations again. The default
  // version must not leave the pin meanwhile, nor name the latest before the
  // first read; without any declarations to read, the latest still opens.
  const defaultVersion = lastRelations === undefined && !declarations.error
    ? null
    : replacementOwnerVersion(versions, lastRelations?.dependencies[ownerId]) ?? versions[0] ?? null;
  return { versions, label, search, declarations, relations, declaredRange, baseline, defaultVersion };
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
    { revalidateIfStale: false, revalidateOnFocus: false, revalidateOnReconnect: false },
  );
  return targets.data?.entries.find((entry) => entry.entryId === target.entryId)?.label ?? null;
}
