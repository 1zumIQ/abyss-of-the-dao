'use client';

import { createContext, useContext } from 'react';

import type {
  ConsumerRegistryActions,
} from '@/modules/registry/ui/ConsumerRegistryActionSlots';

/** Provided once by the consumer layout so Registry pages never thread slots through props. */
export const ConsumerRegistryActionsContext =
  createContext<ConsumerRegistryActions | null>(null);

export function useConsumerRegistryActions(): ConsumerRegistryActions {
  const value = useContext(ConsumerRegistryActionsContext);
  if (!value) {
    throw new Error(
      'useConsumerRegistryActions must be used within '
      + 'ConsumerRegistryActionsContext',
    );
  }
  return value;
}
