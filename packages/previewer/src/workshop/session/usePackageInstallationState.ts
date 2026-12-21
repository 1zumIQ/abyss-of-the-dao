'use client';

import { useMemo, useSyncExternalStore } from 'react';

import { directoryUpdateVersion } from './package-install-model';
import { useWorkshopPreviewPackageStore } from './WorkshopPreviewSession';

type PackageInstallationState = Readonly<{
  coreVersion: string | null;
  installedPackageIds: ReadonlySet<string>;
  isPackageUpdatable(packageId: string, latestAvailableVersion: string | null): boolean;
}>;

/** Projects the applied installation and update availability from the current preview. */
export function usePackageInstallationState(): PackageInstallationState {
  const store = useWorkshopPreviewPackageStore();
  const coreVersion = useSyncExternalStore(store.subscribe, store.getCoreVersion, store.getCoreVersion);
  const selections = useSyncExternalStore(store.subscribe, store.getPackageSelections, store.getPackageSelections);
  return useMemo((): PackageInstallationState => {
    const installedPackageIds = new Set<string>();
    for (const [packageId, selection] of selections) {
      if (selection.actual) installedPackageIds.add(packageId);
    }
    return {
      coreVersion, installedPackageIds,
      isPackageUpdatable: (packageId, latestAvailableVersion) => {
        const selection = selections.get(packageId);
        return selection?.actual === true && directoryUpdateVersion(selection, latestAvailableVersion) !== null;
      },
    };
  }, [coreVersion, selections]);
}
