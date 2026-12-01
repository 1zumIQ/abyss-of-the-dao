import { markExpectedRejection } from '@daoyuan/monitoring/expected-rejection';
import { z } from 'zod';

export const workshopRegistryErrorCodeSchema = z.enum([
  'INVALID_CURSOR',
  'CURSOR_QUERY_MISMATCH',
  'PACKAGE_NOT_FOUND',
  'RELEASE_NOT_FOUND',
  'PUBLISHER_NOT_FOUND',
  'REGISTRY_UNAVAILABLE',
]);

export class WorkshopRegistryError extends Error {
  constructor(
    readonly code: z.infer<typeof workshopRegistryErrorCodeSchema>,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WorkshopRegistryError';
    if (code === 'PACKAGE_NOT_FOUND' || code === 'RELEASE_NOT_FOUND'
      || code === 'PUBLISHER_NOT_FOUND' || code === 'CURSOR_QUERY_MISMATCH') {
      markExpectedRejection(this);
    }
  }
}
