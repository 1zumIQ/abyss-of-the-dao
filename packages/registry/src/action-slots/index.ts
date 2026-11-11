import type { ComponentType } from 'react';

import type { ConsumerDirectoryItemV1 } from '@daoyuan/registry/domain/public-index-query';

type ConsumerRegistryProjectionStatus =
  | 'loading'
  | 'ready'
  | 'failed'
  | 'not-found';

export type WorkshopRegistryFailureCategory =
  | 'compatibility'
  | 'runtime'
  | 'connectivity'
  | 'freshness'
  | 'integrity'
  | 'trust'
  | 'unknown';

export type ConsumerDirectoryPackageActionProps = Readonly<{
  item: ConsumerDirectoryItemV1;
  interactive: boolean;
}>;

type ConsumerExactReleaseActionProps = Readonly<{
  packageId: string;
  version: string;
  availability: 'available' | 'yanked';
  interactive: boolean;
}>;

type ConsumerUnavailablePackageActionProps = Readonly<{
  packageId: string;
  interactive: boolean;
}>;

type ConsumerPackageLinksProps = Readonly<{
  packageId: string;
}>;

export type ConsumerRegistryStatusProps = Readonly<{
  failureCategory: WorkshopRegistryFailureCategory;
  failureId?: string | null;
  interactive: boolean;
  onRetry(): void;
  status: ConsumerRegistryProjectionStatus;
}>;

/**
 * Registry presentation owns layout and projection state. Feature-specific
 * behavior is supplied by the app composition layer as stable component slots.
 */
type ConsumerRegistryActionSlots = Readonly<{
  /** Card actions: primary install action, version pin, and secondary actions. */
  DirectoryPackageAction: ComponentType<ConsumerDirectoryPackageActionProps>;
  /** Installation status beneath the card actions; shares command state with them. */
  DirectoryPackageStatus: ComponentType<ConsumerDirectoryPackageActionProps>;
  ExactReleaseAction: ComponentType<ConsumerExactReleaseActionProps>;
  RegistryStatus: ComponentType<ConsumerRegistryStatusProps>;
  UnavailablePackageAction:
    ComponentType<ConsumerUnavailablePackageActionProps>;
  /**
   * Links from a package's latest page to its pages outside Workshop on the
   * same site. The app decides whether any exist; Registry only places them.
   */
  PackageLinks?: ComponentType<ConsumerPackageLinksProps>;
}>;

/** The consumer's verdict on whether an installed package has a newer release. */
export type IsPackageUpdatable = (
  packageId: string,
  latestAvailableVersion: string | null,
) => boolean;

/**
 * What the app composition layer binds into every consumer Registry page: the
 * action slots plus the installation state the directory scopes filter on.
 */
export type ConsumerRegistryActions = Readonly<{
  slots: ConsumerRegistryActionSlots;
  installedPackageIds: ReadonlySet<string>;
  isPackageUpdatable: IsPackageUpdatable;
}>;
