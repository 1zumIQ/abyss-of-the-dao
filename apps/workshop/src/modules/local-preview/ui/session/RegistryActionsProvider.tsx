'use client';

import { useMemo, type ReactNode } from 'react';

import { availablePackageUpdateVersion } from '@/modules/local-preview/view-model/package-update';
import type {
  ConsumerRegistryActions,
} from '@/modules/registry/ui/ConsumerRegistryActionSlots';
import {
  ConsumerRegistryActionsContext,
} from '@/modules/registry/ui/client/ConsumerRegistryActionsContext';

import { useWorkshopPreview } from './WorkshopPreviewProvider';
import {
  DirectoryPackageIntentAction,
  DirectoryPackageIntentStatus,
  ExactReleaseIntentActions,
  PackageIntentRegistryStatus,
  UnavailablePackageIntentActions,
} from './PackageIntentActions';

const SLOTS = Object.freeze({
  DirectoryPackageAction: DirectoryPackageIntentAction,
  DirectoryPackageStatus: DirectoryPackageIntentStatus,
  ExactReleaseAction: ExactReleaseIntentActions,
  RegistryStatus: PackageIntentRegistryStatus,
  UnavailablePackageAction: UnavailablePackageIntentActions,
}) satisfies ConsumerRegistryActions['slots'];

type InstalledSelection = readonly [
  packageId: string,
  actualVersion: string | null,
  proposedVersion: string | null,
];

/** Binds the preview's package intents and installation state into every consumer Registry page. */
export function RegistryActionsProvider({ children }: Readonly<{ children: ReactNode }>) {
  const { state } = useWorkshopPreview();
  // Applied packages only: an unapplied install plan is not an installation. Keying on
  // this projection keeps the value stable across Worker snapshots that leave it unchanged.
  // The projection lists each package once, so the map below cannot drop a selection.
  const installationKey = JSON.stringify(state.projection.packages.flatMap((selection) => (
    selection.actual
      ? [[selection.packageId, selection.actualVersion, selection.proposedVersion]]
      : []
  )));
  const value = useMemo((): ConsumerRegistryActions => {
    const installed = new Map((JSON.parse(installationKey) as InstalledSelection[]).map(
      ([packageId, actualVersion, proposedVersion]) => [packageId, { actualVersion, proposedVersion }] as const,
    ));
    return {
      slots: SLOTS,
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
  return (
    <ConsumerRegistryActionsContext.Provider value={value}>
      {children}
    </ConsumerRegistryActionsContext.Provider>
  );
}
