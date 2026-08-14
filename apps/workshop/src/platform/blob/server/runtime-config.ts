import 'server-only';

import { z } from 'zod';

import {
  WorkshopBlobProviderConfigurationError,
} from './errors';

const vercelEnvironmentSchema = z.enum(['production', 'preview', 'development']).optional();
const blobTokenSchema = z.string()
  .min(1)
  .max(4_096)
  .regex(/^\S+$/u, { message: 'Blob token must not contain whitespace' });

export type WorkshopBlobEnvironment = 'preview' | 'production';

export type WorkshopRuntimeBlobConfig = Readonly<{
  environment: WorkshopBlobEnvironment;
  publicToken: string;
  privateToken: string;
}>;

type WorkshopBlobTokenVariable =
  | 'BLOB_PUBLIC_WORKSHOP_READ_WRITE_TOKEN'
  | 'BLOB_PRIVATE_WORKSHOP_READ_WRITE_TOKEN'
  | 'BLOB_PUBLIC_WORKSHOP_PREVIEW_READ_WRITE_TOKEN'
  | 'BLOB_PRIVATE_WORKSHOP_PREVIEW_READ_WRITE_TOKEN';

const workshopBlobConfigurationErrorIdentities = new WeakSet<object>();

export class WorkshopBlobConfigurationError
  extends WorkshopBlobProviderConfigurationError {
  constructor(
    readonly environment: WorkshopBlobEnvironment,
    readonly variableName: 'VERCEL_ENV' | WorkshopBlobTokenVariable,
  ) {
    super(`Workshop ${environment} Blob configuration is invalid`);
    this.name = 'WorkshopBlobConfigurationError';
    workshopBlobConfigurationErrorIdentities.add(this);
  }
}

export function isAuthenticWorkshopBlobConfigurationError(
  error: unknown,
): error is WorkshopBlobConfigurationError {
  return typeof error === 'object'
    && error !== null
    && workshopBlobConfigurationErrorIdentities.has(error);
}

const tokenVariables = Object.freeze({
  production: Object.freeze({
    public: 'BLOB_PUBLIC_WORKSHOP_READ_WRITE_TOKEN',
    private: 'BLOB_PRIVATE_WORKSHOP_READ_WRITE_TOKEN',
  }),
  preview: Object.freeze({
    public: 'BLOB_PUBLIC_WORKSHOP_PREVIEW_READ_WRITE_TOKEN',
    private: 'BLOB_PRIVATE_WORKSHOP_PREVIEW_READ_WRITE_TOKEN',
  }),
} satisfies Record<WorkshopBlobEnvironment, Record<'public' | 'private', WorkshopBlobTokenVariable>>);

export function resolveWorkshopRuntimeBlobConfig(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopRuntimeBlobConfig {
  const vercelEnvironment = vercelEnvironmentSchema.safeParse(environment.VERCEL_ENV);
  const target: WorkshopBlobEnvironment = vercelEnvironment.success
    && vercelEnvironment.data === 'production'
    ? 'production'
    : 'preview';

  if (!vercelEnvironment.success) {
    throw new WorkshopBlobConfigurationError(target, 'VERCEL_ENV');
  }

  const variables = tokenVariables[target];
  const publicToken = blobTokenSchema.safeParse(environment[variables.public]);
  if (!publicToken.success) {
    throw new WorkshopBlobConfigurationError(target, variables.public);
  }
  const privateToken = blobTokenSchema.safeParse(environment[variables.private]);
  if (!privateToken.success) {
    throw new WorkshopBlobConfigurationError(target, variables.private);
  }
  if (publicToken.data === privateToken.data) {
    throw new WorkshopBlobConfigurationError(target, variables.private);
  }

  return Object.freeze({
    environment: target,
    publicToken: publicToken.data,
    privateToken: privateToken.data,
  });
}
