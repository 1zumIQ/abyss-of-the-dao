import 'server-only';

import * as z from 'zod';

import {
  WORKSHOP_RUNTIME_ENVIRONMENT_VARIABLE,
  requireWorkshopDeploymentEnvironment,
  type WorkshopRuntimeEnvironmentVariable,
  type WorkshopDeploymentEnvironment,
} from '@daoyuan/schema/workshop-runtime-environment';
import { WORKSHOP_PUBLIC_BLOB_ORIGIN_MAX_BYTES } from '@daoyuan/domain/assets';
import { parseHttpsOrigin } from '@daoyuan/schema/origin';
import {
  WorkshopBlobProviderConfigurationError,
} from './errors';

type WorkshopR2Environment = WorkshopDeploymentEnvironment;

export type WorkshopR2RuntimeConfig = Readonly<{
  environment: WorkshopR2Environment;
  publicOrigin: string;
  accountId: string;
  publicBucketName: string;
  privateBucketName: string;
  accessKeyId: string;
  secretAccessKey: string;
}>;

const VARIABLES = Object.freeze({
  publicOrigin: 'DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN',
  accountId: 'DAOYUAN_WORKSHOP_R2_ACCOUNT_ID',
  accessKeyId: 'DAOYUAN_WORKSHOP_R2_ACCESS_KEY_ID',
  secretAccessKey: 'DAOYUAN_WORKSHOP_R2_SECRET_ACCESS_KEY',
} as const);

type WorkshopR2ConfigurationVariable =
  | WorkshopRuntimeEnvironmentVariable
  | typeof VARIABLES[keyof typeof VARIABLES];

const accountIdSchema = z.string().regex(/^[a-f0-9]{32}$/u);
const credentialSchema = z.string().min(16).max(4_096).regex(/^\S+$/u);
const originSchema = z.string().max(WORKSHOP_PUBLIC_BLOB_ORIGIN_MAX_BYTES)
  .refine((value) => parseHttpsOrigin(value) !== null, 'Expected one canonical HTTPS origin');

const workshopR2ConfigurationErrorIdentities = new WeakSet<object>();

export class WorkshopR2ConfigurationError
  extends WorkshopBlobProviderConfigurationError {
  constructor(readonly variableName: WorkshopR2ConfigurationVariable, options?: ErrorOptions) {
    super('Workshop R2 configuration is invalid', options);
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
  let target: WorkshopR2Environment;
  try {
    target = requireWorkshopDeploymentEnvironment(environment);
  } catch (error) {
    throw new WorkshopR2ConfigurationError(WORKSHOP_RUNTIME_ENVIRONMENT_VARIABLE, { cause: error });
  }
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
  });
}
