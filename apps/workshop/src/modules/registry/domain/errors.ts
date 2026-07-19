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
  }
}

export type WorkshopRegistryErrorCode = z.infer<
  typeof workshopRegistryErrorCodeSchema
>;
