'use client';

import type { ComponentProps } from 'react';

import { ConsumerDirectoryPage } from '@/modules/registry/ui/client/ConsumerDirectoryPage';

import { WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS } from './workshop-preview-registry-action-slots';

type DirectoryPageProps = Omit<
  ComponentProps<typeof ConsumerDirectoryPage>,
  'actionSlots'
>;

export function WorkshopPreviewConsumerDirectoryPage(
  props: DirectoryPageProps,
) {
  return (
    <ConsumerDirectoryPage
      {...props}
      actionSlots={WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS}
    />
  );
}
