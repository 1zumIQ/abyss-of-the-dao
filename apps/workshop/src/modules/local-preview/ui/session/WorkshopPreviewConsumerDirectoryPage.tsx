'use client';

import type { ComponentProps } from 'react';

import { ConsumerDirectoryPage } from '@/modules/registry/ui/client/ConsumerDirectoryPage';

import { WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS } from './workshop-preview-registry-action-slots';
import { useInstalledPackageIds } from './use-installed-package-ids';

type DirectoryPageProps = Omit<
  ComponentProps<typeof ConsumerDirectoryPage>,
  'actionSlots' | 'installedPackageIds'
>;

export function WorkshopPreviewConsumerDirectoryPage(
  props: DirectoryPageProps,
) {
  const installedPackageIds = useInstalledPackageIds();
  return (
    <ConsumerDirectoryPage
      {...props}
      installedPackageIds={installedPackageIds}
      actionSlots={WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS}
    />
  );
}
