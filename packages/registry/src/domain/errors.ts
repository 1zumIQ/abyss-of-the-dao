import * as z from 'zod';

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

/** The current Index offers no such package. Its `_tag` lets an Effect recover from it alone. */
export class RegistryPackageNotFound extends WorkshopRegistryError {
  readonly _tag = 'RegistryPackageNotFound' as const;

  constructor(options?: ErrorOptions) {
    super('PACKAGE_NOT_FOUND', 'package not found', options);
  }
}

/** The package has no such release, or none this read admits. */
export class RegistryReleaseNotFound extends WorkshopRegistryError {
  readonly _tag = 'RegistryReleaseNotFound' as const;

  constructor(options?: ErrorOptions) {
    super('RELEASE_NOT_FOUND', 'release not found', options);
  }
}
