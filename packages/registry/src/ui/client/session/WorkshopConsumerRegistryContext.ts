'use client';

import { createContext, useContext } from 'react';

import type {
  WorkshopConsumerRegistrySessionPort,
  WorkshopConsumerRegistrySessionSnapshot,
} from '@daoyuan/registry/client';

export type WorkshopConsumerRegistryContextValue = WorkshopConsumerRegistrySessionSnapshot & Pick<
  WorkshopConsumerRegistrySessionPort,
  'consumerRegistry' | 'releaseContent' | 'retry' | 'copyPinnedBytesForPreview' | 'cardManifest'
>;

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

/** Optional variant for site chrome rendered outside consumer route groups. */
export function useOptionalWorkshopConsumerRegistry():
  WorkshopConsumerRegistryContextValue | null {
  return useContext(WorkshopConsumerRegistryContext);
}
