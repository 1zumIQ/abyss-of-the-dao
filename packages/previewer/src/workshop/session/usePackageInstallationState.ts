'use client';

import { useMemo } from 'react';

import { availablePackageUpdateVersion } from '@daoyuan/previewer/view-model/package-update';
import { useWorkshopPreview } from './WorkshopPreviewSession';

type PackageInstallationState = Readonly<{
  installedPackageIds: ReadonlySet<string>;
  isPackageUpdatable(packageId: string, latestAvailableVersion: string | null): boolean;
}>;

type InstalledSelection = readonly [
  packageId: string,
  actualVersion: string | null,
  proposedVersion: string | null,
];

/** Projects the applied installation and update availability from the current preview. */
export function usePackageInstallationState(): PackageInstallationState {
  const { state } = useWorkshopPreview();
  // Applied packages only: an unapplied install plan is not an installation. Keying on
  // this projection keeps the value stable across Worker snapshots that leave it unchanged.
  // The projection lists each package once, so the map below cannot drop a selection.
  const installationKey = JSON.stringify(state.projection.packages.flatMap((selection) => (
    selection.actual
      ? [[selection.packageId, selection.actualVersion, selection.proposedVersion]]
      : []
  )));
  return useMemo((): PackageInstallationState => {
    const installed = new Map((JSON.parse(installationKey) as InstalledSelection[]).map(
      ([packageId, actualVersion, proposedVersion]) => [packageId, { actualVersion, proposedVersion }] as const,
    ));
    return {
      installedPackageIds: new Set(installed.keys()),
      // Matches the cards' update badge: an update exists only while the current
      // plan still retains the installed release and the directory's latest
      // release is newer than it.
      isPackageUpdatable: (packageId, latestAvailableVersion) => {
        const selection = installed.get(packageId);
        return selection !== undefined && availablePackageUpdateVersion({
          ...selection,
          latestAvailableVersion,
        }) !== null;
      },
    };
  }, [installationKey]);
}
