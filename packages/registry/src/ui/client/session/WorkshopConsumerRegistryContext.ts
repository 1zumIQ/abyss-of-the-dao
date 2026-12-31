'use client';

import { createContext, useContext } from 'react';

import type {
  WorkshopConsumerRegistrySessionPort,
  WorkshopConsumerRegistrySessionSnapshot,
} from '@daoyuan/registry/client';

export type WorkshopConsumerRegistryContextValue = WorkshopConsumerRegistrySessionSnapshot & Pick<
  WorkshopConsumerRegistrySessionPort,
  'consumerRegistry' | 'retry' | 'copyPinnedBytesForPreview'
> & Readonly<{
  /** Nested Tavern pages cannot open another frame. They read the same available-only preview as its shell. */
  privatePreview?: boolean;
}>;

export const WorkshopConsumerRegistryContext =
  createContext<WorkshopConsumerRegistryContextValue | null>(null);

export function useWorkshopConsumerRegistry():
  WorkshopConsumerRegistryContextValue {
  const value = useContext(WorkshopConsumerRegistryContext);
  if (!value) {
    throw new Error(
      'useWorkshopConsumerRegistry must be used within '
      + 'WorkshopConsumerRegistryProvider',
    );
  }
  return value;
}
