'use client';

import type { ComponentProps } from 'react';

import { ConsumerPackagePage } from '@/modules/registry/ui/client/ConsumerPackagePage';

import { WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS } from './workshop-preview-registry-action-slots';

type PackagePageProps = Omit<
  ComponentProps<typeof ConsumerPackagePage>,
  'actionSlots'
>;

export function WorkshopPreviewConsumerPackagePage(
  props: PackagePageProps,
) {
  return (
    <ConsumerPackagePage
      {...props}
      actionSlots={WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS}
    />
  );
}
