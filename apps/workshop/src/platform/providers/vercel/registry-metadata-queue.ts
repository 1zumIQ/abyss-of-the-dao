import 'server-only';

import type { RegistryMetadataQueueMessageV1 } from '@/modules/registry/domain';

export async function sendWorkshopRegistryMetadataQueueMessage(
  _message: RegistryMetadataQueueMessageV1,
  _options: Readonly<{ delaySeconds?: number }> = {},
): Promise<never> {
  throw new Error('Workshop Registry metadata Queue requires Cloudflare');
}
