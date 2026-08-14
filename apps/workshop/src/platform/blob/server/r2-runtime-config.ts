import 'server-only';

import { z } from 'zod';

import {
  requireWorkshopRuntimeEnvironmentVariable,
} from '@/platform/runtime-environment';
import {
  WorkshopBlobProviderConfigurationError,
} from './errors';

export type WorkshopR2Environment = 'preview' | 'production';

export type WorkshopR2RuntimeConfig = Readonly<{
  environment: WorkshopR2Environment;
  publicOrigin: string;
  accountId: string;
  publicBucketName: string;
  privateBucketName: string;
  accessKeyId: string;
  secretAccessKey: string;
  uploadCallbackHmacKey: string;
}>;

const VARIABLES = Object.freeze({
  publicOrigin: 'DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN',
  accountId: 'DAOYUAN_WORKSHOP_R2_ACCOUNT_ID',
  accessKeyId: 'DAOYUAN_WORKSHOP_R2_ACCESS_KEY_ID',
  secretAccessKey: 'DAOYUAN_WORKSHOP_R2_SECRET_ACCESS_KEY',
  uploadCallbackHmacKey: 'DAOYUAN_WORKSHOP_UPLOAD_CALLBACK_HMAC_KEY',
} as const);

export type WorkshopR2ConfigurationVariable =
  | 'DAOYUAN_ENVIRONMENT'
  | typeof VARIABLES[keyof typeof VARIABLES];

const accountIdSchema = z.string().regex(/^[a-f0-9]{32}$/u);
const credentialSchema = z.string().min(16).max(4_096).regex(/^\S+$/u);
const hmacKeySchema = z.string().min(32).max(4_096);
const originSchema = z.string().max(2_048).refine((value) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:'
      && url.origin === value
      && url.username === ''
      && url.password === '';
  } catch {
    return false;
  }
}, 'Expected one canonical HTTPS origin');

const workshopR2ConfigurationErrorIdentities = new WeakSet<object>();

export class WorkshopR2ConfigurationError
  extends WorkshopBlobProviderConfigurationError {
  constructor(readonly variableName: WorkshopR2ConfigurationVariable) {
    super('Workshop R2 configuration is invalid');
    this.name = 'WorkshopR2ConfigurationError';
    workshopR2ConfigurationErrorIdentities.add(this);
  }
}

export function isAuthenticWorkshopR2ConfigurationError(
  error: unknown,
): error is WorkshopR2ConfigurationError {
  return typeof error === 'object'
    && error !== null
    && workshopR2ConfigurationErrorIdentities.has(error);
}

function required<Value>(
  schema: z.ZodType<Value>,
  environment: Readonly<Record<string, string | undefined>>,
  variableName: typeof VARIABLES[keyof typeof VARIABLES],
): Value {
  const parsed = schema.safeParse(environment[variableName]);
  if (!parsed.success) throw new WorkshopR2ConfigurationError(variableName);
  return parsed.data;
}

export function resolveWorkshopR2RuntimeConfig(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopR2RuntimeConfig {
  let runtimeEnvironment;
  try {
    runtimeEnvironment = requireWorkshopRuntimeEnvironmentVariable(
      environment,
      'DAOYUAN_ENVIRONMENT',
    );
  } catch {
    throw new WorkshopR2ConfigurationError('DAOYUAN_ENVIRONMENT');
  }
  const target: WorkshopR2Environment = runtimeEnvironment === 'production'
    ? 'production'
    : 'preview';
  const prefix = target === 'production'
    ? 'daoyuan-workshop'
    : 'daoyuan-workshop-preview';

  return Object.freeze({
    environment: target,
    publicOrigin: required(originSchema, environment, VARIABLES.publicOrigin),
    accountId: required(accountIdSchema, environment, VARIABLES.accountId),
    publicBucketName: `${prefix}-public`,
    privateBucketName: `${prefix}-private`,
    accessKeyId: required(credentialSchema, environment, VARIABLES.accessKeyId),
    secretAccessKey: required(credentialSchema, environment, VARIABLES.secretAccessKey),
    uploadCallbackHmacKey: required(
      hmacKeySchema,
      environment,
      VARIABLES.uploadCallbackHmacKey,
    ),
  });
}
