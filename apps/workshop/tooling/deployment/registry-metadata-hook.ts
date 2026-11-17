import { z } from 'zod';

import {
  registryMetadataQueueMessageCodec,
  type RegistryMetadataQueueMessageDataV1,
} from '@daoyuan/registry/domain/metadata-queue-message';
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
    /** Defaults to the forced reconciliation that follows an active deploy. */
    message?: RegistryMetadataQueueMessageDataV1;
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
  const message = registryMetadataQueueMessageCodec.encode(
    input.message ?? { kind: 'card_manifest_reconciliation' },
  );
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
