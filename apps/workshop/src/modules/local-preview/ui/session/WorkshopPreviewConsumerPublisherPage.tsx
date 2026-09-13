'use client';

import type { ComponentProps } from 'react';

import { ConsumerPublisherPage } from '@/modules/registry/ui/client/ConsumerPublisherPage';

import { WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS } from './workshop-preview-registry-action-slots';
import { useInstalledPackageIds } from './use-installed-package-ids';

type PublisherPageProps = Omit<
  ComponentProps<typeof ConsumerPublisherPage>,
  'actionSlots' | 'installedPackageIds'
>;

export function WorkshopPreviewConsumerPublisherPage(
  props: PublisherPageProps,
) {
  const installedPackageIds = useInstalledPackageIds();
  return (
    <ConsumerPublisherPage
      {...props}
      installedPackageIds={installedPackageIds}
      actionSlots={WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS}
    />
  );
}
