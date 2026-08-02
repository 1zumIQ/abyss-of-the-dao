'use client';

import type { ComponentProps } from 'react';

import { ConsumerPublisherPage } from '@/modules/registry/ui/client/ConsumerPublisherPage';

import { WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS } from './workshop-preview-registry-action-slots';

type PublisherPageProps = Omit<
  ComponentProps<typeof ConsumerPublisherPage>,
  'actionSlots'
>;

export function WorkshopPreviewConsumerPublisherPage(
  props: PublisherPageProps,
) {
  return (
    <ConsumerPublisherPage
      {...props}
      actionSlots={WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS}
    />
  );
}
