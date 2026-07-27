import 'server-only';

import { z } from 'zod';

import {
  publicationPublicOriginSchema,
  type PublicationEnvironment,
} from '@/modules/publication/domain/shared';

export const WORKSHOP_PUBLICATION_RUNTIME_ENVIRONMENT_VARIABLES = Object.freeze({
  publicBlobOrigin: 'DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN',
} as const);

export type WorkshopPublicationRuntimeEnvironmentVariable =
  typeof WORKSHOP_PUBLICATION_RUNTIME_ENVIRONMENT_VARIABLES[
    keyof typeof WORKSHOP_PUBLICATION_RUNTIME_ENVIRONMENT_VARIABLES
  ] | 'VERCEL_ENV';

export type WorkshopPublicationRuntimeConfiguration = Readonly<{
  environment: PublicationEnvironment;
  trustDomain: PublicationEnvironment;
  publicOrigin: string;
}>;

export class WorkshopPublicationRuntimeConfigurationError extends Error {
  readonly code = 'WORKSHOP_PUBLICATION_RUNTIME_CONFIGURATION_INVALID';

  constructor(
    readonly variableName: WorkshopPublicationRuntimeEnvironmentVariable,
  ) {
    super('Workshop publication runtime configuration is invalid');
    this.name = 'WorkshopPublicationRuntimeConfigurationError';
  }
}

const vercelEnvironmentSchema = z.enum([
  'production',
  'preview',
  'development',
]);

/**
 * Resolves the public object origin independently from Blob credentials. The
 * provider token is an authorization secret, not an object-address contract.
 */
export function resolveWorkshopPublicationRuntimeConfiguration(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopPublicationRuntimeConfiguration {
  const deployment = vercelEnvironmentSchema.safeParse(environment.VERCEL_ENV);
  if (!deployment.success) {
    throw new WorkshopPublicationRuntimeConfigurationError('VERCEL_ENV');
  }
  const target: PublicationEnvironment = deployment.data === 'production'
    ? 'production'
    : 'preview';
  const variableName = WORKSHOP_PUBLICATION_RUNTIME_ENVIRONMENT_VARIABLES.publicBlobOrigin;
  const publicOrigin = publicationPublicOriginSchema.safeParse(
    environment[variableName],
  );
  if (!publicOrigin.success) {
    throw new WorkshopPublicationRuntimeConfigurationError(variableName);
  }
  return Object.freeze({
    environment: target,
    trustDomain: target,
    publicOrigin: publicOrigin.data,
  });
}
