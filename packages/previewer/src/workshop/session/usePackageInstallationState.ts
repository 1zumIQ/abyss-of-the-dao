'use client';

import { useMemo, useSyncExternalStore } from 'react';

import { availablePackageUpdateVersion } from '@daoyuan/previewer/view-model/package-update';
import { useWorkshopPreviewPackageStore } from './WorkshopPreviewSession';

type PackageInstallationState = Readonly<{
  installedPackageIds: ReadonlySet<string>;
  isPackageUpdatable(packageId: string, latestAvailableVersion: string | null): boolean;
}>;

/** Projects the applied installation and update availability from the current preview. */
export function usePackageInstallationState(): PackageInstallationState {
  const store = useWorkshopPreviewPackageStore();
  const selections = useSyncExternalStore(store.subscribe, store.getPackageSelections, store.getPackageSelections);
  return useMemo((): PackageInstallationState => {
    const installedPackageIds = new Set<string>();
    for (const [packageId, selection] of selections) {
      if (selection.actual) installedPackageIds.add(packageId);
    }
    return {
      installedPackageIds,
      // Matches the cards' update badge: an update exists only while the current
      // plan still retains the installed release and the directory's latest
      // release is newer than it.
      isPackageUpdatable: (packageId, latestAvailableVersion) => {
        const selection = selections.get(packageId);
        return selection?.actual === true && availablePackageUpdateVersion({
          actualVersion: selection.actualVersion,
          proposedVersion: selection.proposedVersion,
          latestAvailableVersion,
        }) !== null;
      },
    };
  }, [selections]);
}
