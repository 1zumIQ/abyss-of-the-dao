'use client';

import type { ComponentProps } from 'react';

import { ConsumerDirectoryPage } from '@/modules/registry/ui/client/ConsumerDirectoryPage';

import { WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS } from './workshop-preview-registry-action-slots';
import { useInstalledPackageIds, usePackageUpdateAvailability } from './use-installed-package-ids';

type DirectoryPageProps = Omit<
  ComponentProps<typeof ConsumerDirectoryPage>,
  'actionSlots' | 'installedPackageIds' | 'isPackageUpdatable'
>;

export function WorkshopPreviewConsumerDirectoryPage(
  props: DirectoryPageProps,
) {
  const installedPackageIds = useInstalledPackageIds();
  const isPackageUpdatable = usePackageUpdateAvailability();
  return (
    <ConsumerDirectoryPage
      {...props}
      installedPackageIds={installedPackageIds}
      isPackageUpdatable={isPackageUpdatable}
      actionSlots={WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS}
    />
  );
}
