import { z } from 'zod';

import { registryMetadataQueueMessageCodec } from '@/modules/registry/domain';
import {
  pushWorkshopCloudflareQueueMessage,
  resolveWorkshopCloudflareQueueId,
} from '@/platform/cloudflare-queue-api';
import {
  workshopRegistryMetadataQueueNames,
} from '@/platform/registry-metadata-queue-topology';

import type { WorkshopDeploymentTarget } from './contracts';

const accountIdSchema = z.string().regex(/^[a-f0-9]{32}$/u);
const apiTokenSchema = z.string()
  .min(1)
  .max(65_536)
  .refine(value => !value.includes('\0'));

export type WorkshopRegistryDeploymentHook = Readonly<{
  publish: () => Promise<void>;
}>;

/**
 * Resolves the exact target Queue before an active deploy, then retains only
 * that provider identity for the post-deploy push. This prevents credentials
 * or Queue discovery failures from being noticed only after traffic changed.
 */
export async function prepareWorkshopRegistryDeploymentHook(
  input: Readonly<{
    accountId: string;
    apiToken: string | null | undefined;
    target: WorkshopDeploymentTarget;
  }>,
  fetchImplementation: typeof fetch = fetch,
): Promise<WorkshopRegistryDeploymentHook> {
  const configuration = Object.freeze({
    accountId: accountIdSchema.parse(input.accountId),
    apiToken: apiTokenSchema.parse(input.apiToken),
  });
  const queueId = await resolveWorkshopCloudflareQueueId(
    configuration,
    workshopRegistryMetadataQueueNames[input.target],
    fetchImplementation,
  );
  const message = registryMetadataQueueMessageCodec.encode({
    kind: 'card_manifest_reconciliation',
  });
  return Object.freeze({
    publish: () => pushWorkshopCloudflareQueueMessage(
      configuration,
      queueId,
      message,
      {},
      fetchImplementation,
    ),
  });
}
