'use client';

import { createContext, useContext } from 'react';

import type {
  WorkshopConsumerRegistryClient,
  WorkshopConsumerRegistryPinnedBytesV1,
  WorkshopConsumerRegistrySessionStatus,
  WorkshopConsumerRegistrySnapshotSourceV1,
  WorkshopConsumerReleaseContentClient,
} from '@daoyuan/registry/client';
import type {
  WorkshopRegistrySnapshotFailureReason,
} from '@daoyuan/domain/registry/consumer-failure';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';

export type WorkshopConsumerRegistryContextValue = Readonly<{
  status: WorkshopConsumerRegistrySessionStatus;
  failureReason: WorkshopRegistrySnapshotFailureReason | null;
  failure?: WorkshopFailureDetailsData | null;
  registrySnapshotSource: WorkshopConsumerRegistrySnapshotSourceV1 | null;
  readOnly: boolean;
  consumerRegistry: WorkshopConsumerRegistryClient;
  releaseContent: WorkshopConsumerReleaseContentClient;
  retry(): Promise<boolean>;
  copyPinnedBytesForPreview(): Promise<WorkshopConsumerRegistryPinnedBytesV1>;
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

/** Optional variant for site chrome rendered outside consumer route groups. */
export function useOptionalWorkshopConsumerRegistry():
  WorkshopConsumerRegistryContextValue | null {
  return useContext(WorkshopConsumerRegistryContext);
}
