import type { ComponentType } from 'react';

import type { ConsumerDirectoryItemV1 } from '@/modules/registry/domain/public-index-query';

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
}>;

export type ConsumerExactReleaseActionProps = Readonly<{
  packageId: string;
  version: string;
  availability: 'available' | 'yanked';
  interactive: boolean;
}>;

export type ConsumerUnavailablePackageActionProps = Readonly<{
  packageId: string;
  interactive: boolean;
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
export type ConsumerRegistryActionSlots = Readonly<{
  /** 卡片操作区(安装主按钮 + Pin 固定 + 次操作)。 */
  DirectoryPackageAction: ComponentType<ConsumerDirectoryPackageActionProps>;
  /** 卡片操作区下方的安装状态;与操作区共享命令状态。 */
  DirectoryPackageStatus: ComponentType<ConsumerDirectoryPackageActionProps>;
  ExactReleaseAction: ComponentType<ConsumerExactReleaseActionProps>;
  RegistryStatus: ComponentType<ConsumerRegistryStatusProps>;
  UnavailablePackageAction:
    ComponentType<ConsumerUnavailablePackageActionProps>;
}>;
