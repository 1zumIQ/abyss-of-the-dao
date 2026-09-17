'use client';

import type { ComponentProps } from 'react';

import { ConsumerPublisherPage } from '@/modules/registry/ui/client/ConsumerPublisherPage';

import { WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS } from './workshop-preview-registry-action-slots';
import { useInstalledPackageIds, usePackageUpdateAvailability } from './use-installed-package-ids';

type PublisherPageProps = Omit<
  ComponentProps<typeof ConsumerPublisherPage>,
  'actionSlots' | 'installedPackageIds' | 'isPackageUpdatable'
>;

export function WorkshopPreviewConsumerPublisherPage(
  props: PublisherPageProps,
) {
  const installedPackageIds = useInstalledPackageIds();
  const isPackageUpdatable = usePackageUpdateAvailability();
  return (
    <ConsumerPublisherPage
      {...props}
      installedPackageIds={installedPackageIds}
      isPackageUpdatable={isPackageUpdatable}
      actionSlots={WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS}
    />
  );
}
