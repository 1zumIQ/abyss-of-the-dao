import 'server-only';

import type { WorkshopCleanupOutboxTopic } from '@/modules/cleanup/domain';
import type { SanitizedWorkshopError } from '@/platform/observability';

export function projectWorkshopCleanupQueueFailure(
  _error: unknown,
): SanitizedWorkshopError {
  return Object.freeze({ kind: 'UnknownFailure' });
}

export async function sendWorkshopCleanupQueueMessage(
  _topic: WorkshopCleanupOutboxTopic,
  _payload: unknown,
  _options: Readonly<{ delaySeconds?: number }> = {},
): Promise<void> {
  throw new Error('Workshop cleanup Queue publishing requires the Cloudflare runtime');
}
