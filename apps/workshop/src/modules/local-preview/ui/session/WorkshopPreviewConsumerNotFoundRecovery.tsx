'use client';

import type { ComponentProps } from 'react';

import { ConsumerNotFoundRecovery } from '@/modules/registry/ui/client/ConsumerNotFoundRecovery';

import { WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS } from './workshop-preview-registry-action-slots';

type NotFoundRecoveryProps = Omit<
  ComponentProps<typeof ConsumerNotFoundRecovery>,
  'actionSlots'
>;

export function WorkshopPreviewConsumerNotFoundRecovery(
  props: NotFoundRecoveryProps,
) {
  return (
    <ConsumerNotFoundRecovery
      {...props}
      actionSlots={WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS}
    />
  );
}
