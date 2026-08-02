'use client';

import type { ComponentProps } from 'react';

import { ConsumerExactReleasePage } from '@/modules/registry/ui/client/ConsumerExactReleasePage';

import { WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS } from './workshop-preview-registry-action-slots';

type ExactReleasePageProps = Omit<
  ComponentProps<typeof ConsumerExactReleasePage>,
  'actionSlots'
>;

export function WorkshopPreviewConsumerExactReleasePage(
  props: ExactReleasePageProps,
) {
  return (
    <ConsumerExactReleasePage
      {...props}
      actionSlots={WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS}
    />
  );
}
