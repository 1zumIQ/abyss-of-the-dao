'use client';

import { useMemo } from 'react';
import { availablePackageUpdateVersion } from '@/modules/local-preview/ui/view-model/package-update';
import { useWorkshopPreview } from './WorkshopPreviewProvider';

/** Applied packages only: an unapplied install plan is not an installation. */
export function useInstalledPackageIds(): ReadonlySet<string> {
  const { state } = useWorkshopPreview();
  return useMemo(() => new Set(state.projection.packages
    .filter((item) => item.actual)
    .map((item) => item.packageId)), [state.projection.packages]);
}

/**
 * Matches the update badge the cards already show: an update exists only
 * while the current plan still retains the installed release and the
 * directory's latest release is newer than it.
 */
export function usePackageUpdateAvailability(): (
  packageId: string,
  latestAvailableVersion: string | null,
) => boolean {
  const { state } = useWorkshopPreview();
  return useMemo(() => {
    const selections = new Map(state.projection.packages.map((selection) => (
      [selection.packageId, selection] as const
    )));
    return (packageId: string, latestAvailableVersion: string | null) => {
      const selection = selections.get(packageId);
      if (!selection?.actual) return false;
      return availablePackageUpdateVersion({
        actualVersion: selection.actualVersion,
        proposedVersion: selection.proposedVersion,
        latestAvailableVersion,
      }) !== null;
    };
  }, [state.projection.packages]);
}
