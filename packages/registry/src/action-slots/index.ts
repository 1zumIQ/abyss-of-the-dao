import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import type { ComponentType, ReactNode } from 'react';

import type { WorkshopRegistrySnapshotFailureReason } from '@daoyuan/domain/registry/consumer-failure';
import type { ConsumerDirectoryItemV1, ConsumerExactReleaseV1 } from '@daoyuan/registry/domain/public-index-query';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';

export type ConsumerRegistryProjectionStatus =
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
  /**
   * Registry's favorite control for the item. Favorites belong to Registry, so
   * the action slot only places it among the card's utilities.
   */
  favorite?: ReactNode;
}>;

type ConsumerExactReleaseActionProps = Readonly<{
  latest?: boolean;
  packageId: string;
  version: string;
  availability: ConsumerExactReleaseV1['availability'];
  interactive: boolean;
}>;

type ConsumerUnavailablePackageActionProps = Readonly<{
  packageId: string;
  interactive: boolean;
}>;

type ConsumerPackageLinksProps = Readonly<{
  packageId: string;
}>;

type ConsumerShareActionProps = Readonly<{
  packageId: string;
  /** The exact release to share; without one, the package as its latest page shows it. */
  version?: string;
  title: string;
}>;

export type ConsumerRegistryStatusProps = Readonly<{
  /** The reason, not only its category, so a status can give reason-specific guidance such as a clock correction. */
  failureReason: WorkshopRegistrySnapshotFailureReason | null;
  /** The copyable details of the reported failure. */
  failure?: WorkshopFailureDetailsData | null;
  interactive: boolean;
  onRetry(): void;
  status: ConsumerRegistryProjectionStatus;
}>;

/** The matching Wiki path, null for Workshop, or undefined while the public lookup is pending. */
export type ConsumerEntryEmbedResolver = (entryId: string, kind: WikiEntryKind) => string | null | undefined;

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
  /** Shares the package or exact release a page shows, beside its facts. */
  ShareAction?: ComponentType<ConsumerShareActionProps>;
  /**
   * A hook giving, for one release, the embed of each entry whose public Wiki
   * document was written against that release. The app decides which entries
   * have one; Registry asks only for character and worldbook entries and opens
   * the embed in place of its own preview.
   */
  useEntryWikiEmbed?: (packageId: string, version: string) => ConsumerEntryEmbedResolver;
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
  coreVersion?: string | null;
  installedPackageIds: ReadonlySet<string>;
  isPackageUpdatable: IsPackageUpdatable;
}>;
