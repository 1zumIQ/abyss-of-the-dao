import * as z from 'zod';

/** Whether a published release can still be selected. A yanked one stays listed under its exact version. */
export const registryReleaseAvailabilitySchemaV1 = z.enum([
  'available',
  'yanked',
]);

export type RegistryReleaseAvailability = z.infer<typeof registryReleaseAvailabilitySchemaV1>;
