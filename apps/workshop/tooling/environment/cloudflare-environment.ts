import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import {
  developmentPortOffset,
  shiftDevelopmentOriginPort,
} from '@daoyuan/config/development-ports';
import {
  localEnvironmentFallback,
  readLocalEnvironmentFile,
} from '@daoyuan/config/local-environment';
import { parse as parseDotenv } from 'dotenv';
import { z } from 'zod';

import type { WorkshopDeploymentTarget } from '../deployment/contracts';

const sharedRuntimeVariableNames = Object.freeze([
  'CONSUMER_SUBJECT_HMAC_SECRET',
  'DAOYUAN_AUTH_ORIGIN',
  'DAOYUAN_AUTH_SESSION_SECRET',
  'DAOYUAN_WORKSHOP_DISCORD_SUBJECT_HMAC_KEYRING',
  'DAOYUAN_WORKSHOP_DYMOD_SIGNING_KEYRING',
  'DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY',
  'DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN',
  'DAOYUAN_WORKSHOP_PUBLISHER_HMAC_KEY',
  'DAOYUAN_WORKSHOP_R2_ACCESS_KEY_ID',
  'DAOYUAN_WORKSHOP_R2_ACCOUNT_ID',
  'DAOYUAN_WORKSHOP_R2_SECRET_ACCESS_KEY',
  'KV_REST_API_TOKEN',
  'KV_REST_API_URL',
  'PUBLIC_SITE_ORIGIN',
] as const);

export const cloudflareRuntimeVariableNames = Object.freeze({
  preview: Object.freeze([
    ...sharedRuntimeVariableNames,
    'DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET',
  ]),
  production: Object.freeze([
    ...sharedRuntimeVariableNames,
    'CRON_SECRET',
    'DAOYUAN_PRODUCTION_READINESS_SECRET',
  ]),
} as const);

// The operator machine route is disabled until both operator variables exist.
const cloudflareOptionalRuntimeVariableNames = Object.freeze([
  'DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID',
  'DAOYUAN_WORKSHOP_OPERATOR_TOKEN',
  'DAOYUAN_WORKSHOP_SENTRY_ENABLED',
  'SENTRY_DSN',
] as const);

const cloudflareOptionalBrowserBuildVariableNames = Object.freeze([
  'NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED',
  'NEXT_PUBLIC_SENTRY_DSN',
] as const);

/** Local development opts in to the Script Review Sandbox (Docker) and classifier (billed remote gateway). */
const SCRIPT_REVIEW_DEVELOPMENT_OPT_INS = Object.freeze([
  'DAOYUAN_WORKSHOP_SCRIPT_REVIEW_CONTAINERS',
  'DAOYUAN_WORKSHOP_SCRIPT_REVIEW_AI',
] as const);

export const WORKSHOP_LOCAL_HYPERDRIVE_CONNECTION_VARIABLE =
  'CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_WORKSHOP_DATABASE' as const;

export const WORKSHOP_DEVELOPMENT_QUEUE_ACCOUNT_ID_VARIABLE =
  'DAOYUAN_WORKSHOP_DEVELOPMENT_QUEUE_ACCOUNT_ID' as const;
export const WORKSHOP_DEVELOPMENT_QUEUE_API_TOKEN_VARIABLE =
  'DAOYUAN_WORKSHOP_DEVELOPMENT_QUEUE_API_TOKEN' as const;

type CloudflareRuntimeVariableName =
  typeof cloudflareRuntimeVariableNames[
    keyof typeof cloudflareRuntimeVariableNames
  ][number];

export type CloudflareDeploymentInput = Readonly<{
  accountId: string;
  flagshipAppId: string;
  apiToken: string | null;
  runtimeVariables: Readonly<Record<string, string>>;
  browserBuildVariables: Readonly<Record<string, string>>;
}>;

const accountIdSchema = z.string().regex(/^[a-f0-9]{32}$/u);
const nonEmptyValueSchema = z.string()
  .min(1)
  .max(65_536)
  .refine((value) => !value.includes('\0'));
const canonicalHttpsOriginSchema = z.url().max(2_048).superRefine(
  (value, context) => {
    const url = new URL(value);
    if (
      url.protocol !== 'https:'
      || url.origin !== value
      || url.username !== ''
      || url.password !== ''
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Expected one canonical HTTPS origin',
      });
    }
  },
);
const canonicalDevelopmentOriginSchema = z.url().max(2_048).superRefine(
  (value, context) => {
    const url = new URL(value);
    const isLoopback = url.hostname === '127.0.0.1'
      || url.hostname === 'localhost'
      || url.hostname === '[::1]';
    if (
      url.origin !== value
      || url.username !== ''
      || url.password !== ''
      || (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback))
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Expected one canonical development origin',
      });
    }
  },
);
const cloudflareDevelopmentOriginSchema = z.strictObject({
  DAOYUAN_AUTH_ORIGIN: canonicalDevelopmentOriginSchema,
  PUBLIC_SITE_ORIGIN: canonicalDevelopmentOriginSchema,
}).refine(
  (value) => value.DAOYUAN_AUTH_ORIGIN === value.PUBLIC_SITE_ORIGIN,
  {
    path: ['DAOYUAN_AUTH_ORIGIN'],
    message: 'Authentication and public site origins must match',
  },
);

const localPostgresUrlSchema = z.string().superRefine((value, context) => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    context.addIssue({ code: 'custom', message: 'Expected a PostgreSQL URL' });
    return;
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol)
    || !url.username
    || !url.password
    || !url.hostname.includes('-pooler.')
    || url.pathname === '/'
    || url.hash
  ) {
    context.addIssue({ code: 'custom', message: 'Expected a pooled PostgreSQL URL' });
  }
});
const workersBuildInputSchema = z.strictObject({
  DAOYUAN_ENVIRONMENT: z.enum(['preview', 'production']),
  DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: z.literal('cloudflare'),
  DAOYUAN_WORKSHOP_ZONE_ENABLED: z.literal('true'),
  DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY: nonEmptyValueSchema,
  DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: canonicalHttpsOriginSchema,
  PUBLIC_SITE_ORIGIN: canonicalHttpsOriginSchema,
  NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED: z.string().optional(),
  NEXT_PUBLIC_SENTRY_DSN: z.string().optional(),
  DAOYUAN_WORKSHOP_SENTRY_ENABLED: z.string().optional(),
  SENTRY_DSN: z.string().optional(),
  DAOYUAN_WORKSHOP_PRODUCTION_FLAGSHIP_APP_ID: z.string().optional(),
});

export type CloudflareWorkersBuildInput = z.infer<
  typeof workersBuildInputSchema
>;

const cloudflareVariablePrefixes = Object.freeze([
  'APPLAUSE_',
  'BLOB_',
  'CLOUDFLARE_',
  'DAOYUAN_',
  'KV_',
  'NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_',
  'NEXT_PUBLIC_SENTRY_',
  'SENTRY_',
  'STORAGE_',
  'VERCEL_',
  'WORKSHOP_',
]);

function formatInvalidVariables(variables: readonly string[]): string {
  return `Invalid Cloudflare Workshop deployment input:\n${
    [...new Set(variables)].sort().map((name) => `- ${name}`).join('\n')
  }`;
}

function parseRequiredValue(
  values: Readonly<Record<string, string | undefined>>,
  name: CloudflareRuntimeVariableName,
  invalidVariables: string[],
): string {
  const parsed = nonEmptyValueSchema.safeParse(values[name]);
  if (!parsed.success) {
    invalidVariables.push(name);
    return '';
  }
  return parsed.data;
}

function selectOptionalValues(
  values: Readonly<Record<string, string | undefined>>,
  names: readonly string[],
): Readonly<Record<string, string>> {
  return Object.freeze(Object.fromEntries(names.flatMap((name) => {
    const parsed = nonEmptyValueSchema.safeParse(values[name]);
    return parsed.success
      ? [[name, parsed.data]]
      : [];
  })));
}

// Preview keeps its existing Flagship application; Production must be separate.
export function resolveCloudflareFlagshipAppId(
  target: WorkshopDeploymentTarget,
  values: Readonly<Record<string, string | undefined>>,
): string {
  const previewAppId = '8e5d3f69-8436-4373-8fe5-d87c714ee576';
  if (target === 'preview') return previewAppId;
  const parsed = z.uuid().safeParse(values.DAOYUAN_WORKSHOP_PRODUCTION_FLAGSHIP_APP_ID);
  if (!parsed.success || parsed.data.toLowerCase() === previewAppId) {
    throw new Error(
      'DAOYUAN_WORKSHOP_PRODUCTION_FLAGSHIP_APP_ID must identify a separate Production Flagship application',
    );
  }
  return parsed.data.toLowerCase();
}

export function parseCloudflareDeploymentInput(
  target: WorkshopDeploymentTarget,
  values: Readonly<Record<string, string | undefined>>,
): CloudflareDeploymentInput {
  const invalidVariables: string[] = [];
  const flagshipAppId = resolveCloudflareFlagshipAppId(target, values);
  const accountId = accountIdSchema.safeParse(values.CLOUDFLARE_ACCOUNT_ID);
  if (!accountId.success) invalidVariables.push('CLOUDFLARE_ACCOUNT_ID');
  const exactAccountId = accountId.success ? accountId.data : '';

  const runtimeVariables = Object.freeze({
    ...Object.fromEntries(
      cloudflareRuntimeVariableNames[target].map((name) => [
        name,
        parseRequiredValue(values, name, invalidVariables),
      ]),
    ) as Record<CloudflareRuntimeVariableName, string>,
    ...selectOptionalValues(values, cloudflareOptionalRuntimeVariableNames),
  });
  const browserBuildVariables = selectOptionalValues(
    values,
    cloudflareOptionalBrowserBuildVariableNames,
  );

  const runtimeEnvironment = values.DAOYUAN_ENVIRONMENT;
  if (
    runtimeEnvironment !== undefined
    && runtimeEnvironment !== ''
    && runtimeEnvironment !== target
  ) {
    invalidVariables.push('DAOYUAN_ENVIRONMENT');
  }

  for (const name of [
    'DAOYUAN_AUTH_ORIGIN',
    'DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN',
    'KV_REST_API_URL',
    'PUBLIC_SITE_ORIGIN',
  ] as const) {
    if (!canonicalHttpsOriginSchema.safeParse(runtimeVariables[name]).success) {
      invalidVariables.push(name);
    }
  }
  if (runtimeVariables.DAOYUAN_AUTH_ORIGIN !== runtimeVariables.PUBLIC_SITE_ORIGIN) {
    invalidVariables.push('DAOYUAN_AUTH_ORIGIN', 'PUBLIC_SITE_ORIGIN');
  }
  if (runtimeVariables.DAOYUAN_WORKSHOP_R2_ACCOUNT_ID !== exactAccountId) {
    invalidVariables.push('DAOYUAN_WORKSHOP_R2_ACCOUNT_ID');
  }

  if (invalidVariables.length > 0) {
    throw new Error(formatInvalidVariables(invalidVariables));
  }

  const apiToken = values.CLOUDFLARE_API_TOKEN;
  return Object.freeze({
    accountId: exactAccountId,
    flagshipAppId,
    apiToken: typeof apiToken === 'string' && apiToken.length > 0
      ? apiToken
      : null,
    runtimeVariables,
    browserBuildVariables,
  });
}

export function parseCloudflareWorkersBuildInput(
  values: Readonly<Record<string, string | undefined>>,
): CloudflareWorkersBuildInput {
  const parsed = workersBuildInputSchema.safeParse(Object.fromEntries(
    Object.keys(workersBuildInputSchema.shape).map((name) => [name, values[name]]),
  ));
  if (!parsed.success) {
    throw new Error('Invalid Cloudflare Workshop Workers Builds input');
  }
  resolveCloudflareFlagshipAppId(parsed.data.DAOYUAN_ENVIRONMENT, parsed.data);
  return parsed.data;
}

export async function cloudflareWorkersBuildEnvironment(
  projectRoot: string,
  source: Readonly<NodeJS.ProcessEnv>,
  input: CloudflareWorkersBuildInput,
): Promise<NodeJS.ProcessEnv> {
  return Object.assign(await cleanCloudflareEnvironment(projectRoot, source), input, {
    DAOYUAN_WORKSHOP_DEPLOYMENT_TARGET: input.DAOYUAN_ENVIRONMENT,
    CLOUDFLARE_ENV: input.DAOYUAN_ENVIRONMENT,
    CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
    CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
  });
}

async function readOptionalEnvironmentFile(
  path: string,
  required: boolean,
): Promise<Record<string, string>> {
  try {
    return Object.fromEntries(
      Object.entries(parseDotenv(await readFile(path, 'utf8'))).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' && !required) {
      return {};
    }
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error(`Cloudflare deployment input file is unavailable: ${path}`, { cause: error });
    }
    throw error;
  }
}

export async function readCloudflareDeploymentInput(
  projectRoot: string,
  target: WorkshopDeploymentTarget,
  environment: Readonly<Record<string, string | undefined>>,
): Promise<CloudflareDeploymentInput> {
  return parseCloudflareDeploymentInput(
    target,
    await readCloudflareEnvironment(projectRoot, target, environment),
  );
}

export async function readCloudflareEnvironment(
  projectRoot: string,
  target: WorkshopDeploymentTarget,
  environment: Readonly<Record<string, string | undefined>>,
): Promise<Readonly<Record<string, string>>> {
  const configuredPath = environment.DAOYUAN_WORKSHOP_DEPLOYMENT_ENV_FILE;
  const inputPath = configuredPath
    ? resolve(projectRoot, configuredPath)
    : resolve(projectRoot, `.env.cloudflare.${target}`);
  const fileEnvironment = await readOptionalEnvironmentFile(
    inputPath,
    configuredPath !== undefined && configuredPath !== '',
  );
  const processEnvironment = Object.fromEntries(
    Object.entries(environment).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
  return Object.freeze({
    ...fileEnvironment,
    ...processEnvironment,
  });
}

export function isCloudflareVariable(name: string): boolean {
  return cloudflareVariablePrefixes.some((prefix) => name.startsWith(prefix));
}

async function namesFromLocalEnvironmentFiles(
  projectRoot: string,
): Promise<ReadonlySet<string>> {
  const names = new Set<string>();
  await Promise.all([
    '.env.production.local',
    '.env.local',
    '.env.production',
    '.env',
  ].map(async (filename) => {
    try {
      const values = parseDotenv(
        await readFile(resolve(projectRoot, filename), 'utf8'),
      );
      for (const name of Object.keys(values)) names.add(name);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }));
  return names;
}

async function cleanCloudflareEnvironment(
  projectRoot: string,
  source: Readonly<NodeJS.ProcessEnv>,
): Promise<NodeJS.ProcessEnv> {
  const environment: NodeJS.ProcessEnv = { ...source };
  const localNames = await namesFromLocalEnvironmentFiles(projectRoot);
  for (const name of new Set([
    ...Object.keys(environment).filter(isCloudflareVariable),
    ...localNames,
  ])) {
    environment[name] = '';
  }
  return environment;
}

export async function isolatedCloudflareBuildEnvironment(
  projectRoot: string,
  source: Readonly<NodeJS.ProcessEnv>,
  target: WorkshopDeploymentTarget,
  input?: CloudflareDeploymentInput,
): Promise<NodeJS.ProcessEnv> {
  const environment = await cleanCloudflareEnvironment(projectRoot, source);
  const selectedValues = input?.runtimeVariables ?? Object.fromEntries(
    [
      ...cloudflareRuntimeVariableNames[target],
      ...cloudflareOptionalRuntimeVariableNames,
    ].flatMap((name) => {
      const value = source[name];
      return typeof value === 'string' ? [[name, value]] : [];
    }),
  );
  const browserBuildValues = input?.browserBuildVariables
    ?? selectOptionalValues(source, cloudflareOptionalBrowserBuildVariableNames);
  if (target === 'production') {
    environment.DAOYUAN_WORKSHOP_PRODUCTION_FLAGSHIP_APP_ID = input?.flagshipAppId
      ?? resolveCloudflareFlagshipAppId(target, source);
  }
  Object.assign(environment, selectedValues, browserBuildValues, {
    DAOYUAN_SENTRY_SOURCE_MAPS: source.DAOYUAN_SENTRY_SOURCE_MAPS ?? '',
    DAOYUAN_ENVIRONMENT: target,
    DAOYUAN_WORKSHOP_DEPLOYMENT_TARGET: target,
    DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'cloudflare',
    DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
    CLOUDFLARE_ENV: target,
    CLOUDFLARE_INCLUDE_PROCESS_ENV: 'true',
    CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
  });
  return environment;
}

export async function localCloudflareBuildEnvironment(
  projectRoot: string,
  source: Readonly<NodeJS.ProcessEnv>,
): Promise<NodeJS.ProcessEnv> {
  return Object.assign(await cleanCloudflareEnvironment(projectRoot, source), {
    DAOYUAN_ENVIRONMENT: 'development',
    DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'cloudflare',
    DAOYUAN_WORKSHOP_ZONE_ENABLED: 'false',
    CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
    CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
  });
}

export async function cloudflareDevelopmentEnvironment(
  projectRoot: string,
  source: Readonly<NodeJS.ProcessEnv>,
): Promise<NodeJS.ProcessEnv> {
  // Preview inputs come from `.env.cloudflare.preview` (or the configured
  // file) and never from stray shell variables. A cloud session without that
  // file reads its environment variables through the checked-in template, as
  // cloud setup does when it writes the file; local origins likewise.
  const configuredInput = source.DAOYUAN_WORKSHOP_DEPLOYMENT_ENV_FILE;
  const previewFile = resolve(projectRoot, '.env.cloudflare.preview');
  const rawInput = configuredInput || existsSync(previewFile)
    ? await readCloudflareEnvironment(projectRoot, 'preview', {
        DAOYUAN_WORKSHOP_DEPLOYMENT_ENV_FILE: configuredInput,
      })
    : Object.freeze(localEnvironmentFallback(
        resolve(projectRoot, '.env.cloudflare.example'),
        { environment: source },
      ));
  const input = parseCloudflareDeploymentInput('preview', rawInput);
  const developmentOrigins = cloudflareDevelopmentOriginSchema.parse(
    readLocalEnvironmentFile(
      resolve(projectRoot, '.env.cloudflare.development'),
      resolve(projectRoot, '.env.cloudflare.development.example'),
      { environment: source },
    ),
  );
  const portOffset = developmentPortOffset(source);
  const developmentOriginsAtPort = {
    DAOYUAN_AUTH_ORIGIN: shiftDevelopmentOriginPort(
      developmentOrigins.DAOYUAN_AUTH_ORIGIN,
      portOffset,
    ),
    PUBLIC_SITE_ORIGIN: shiftDevelopmentOriginPort(
      developmentOrigins.PUBLIC_SITE_ORIGIN,
      portOffset,
    ),
  };
  const localConnectionString = localPostgresUrlSchema.safeParse(
    rawInput.STORAGE_PREVIEW_DATABASE_URL,
  );
  if (!localConnectionString.success) {
    throw new Error(formatInvalidVariables(['STORAGE_PREVIEW_DATABASE_URL']));
  }
  const apiToken = nonEmptyValueSchema.safeParse(rawInput.CLOUDFLARE_API_TOKEN);
  if (!apiToken.success) {
    throw new Error(formatInvalidVariables(['CLOUDFLARE_API_TOKEN']));
  }
  return Object.assign(await cleanCloudflareEnvironment(projectRoot, source),
    input.runtimeVariables,
    input.browserBuildVariables,
    {
      ...developmentOrigins,
      ...developmentOriginsAtPort,
      // cleanCloudflareEnvironment strips every DAOYUAN_* value, so the port
      // offset and the Script Review opt-ins have to be written back for the
      // Vite config child process.
      ...(portOffset === 0 ? {} : { DAOYUAN_DEV_PORT_OFFSET: String(portOffset) }),
      ...Object.fromEntries(SCRIPT_REVIEW_DEVELOPMENT_OPT_INS
        .filter((name) => source[name] === 'true')
        .map((name) => [name, 'true'])),
      DAOYUAN_ENVIRONMENT: 'development',
      DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'cloudflare',
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
      // Remote R2 bindings authenticate through miniflare's process
      // environment; account identity and token stay out of .dev.vars.
      CLOUDFLARE_ACCOUNT_ID: input.accountId,
      CLOUDFLARE_API_TOKEN: apiToken.data,
      CLOUDFLARE_ENV: '',
      CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
      CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
      [WORKSHOP_LOCAL_HYPERDRIVE_CONNECTION_VARIABLE]:
        localConnectionString.data,
      // Wrangler does not currently implement remote Queue producers in local
      // development. The Cloudflare provider uses the supported Queue HTTP
      // Push API instead, while deployed environments keep native bindings.
      [WORKSHOP_DEVELOPMENT_QUEUE_ACCOUNT_ID_VARIABLE]: input.accountId,
      [WORKSHOP_DEVELOPMENT_QUEUE_API_TOKEN_VARIABLE]: apiToken.data,
    });
}

export function formatCloudflareDevelopmentVariables(
  environment: Readonly<Record<string, string | undefined>>,
): string {
  const names = [
    ...cloudflareRuntimeVariableNames.preview,
    ...cloudflareOptionalRuntimeVariableNames.filter(
      name => typeof environment[name] === 'string' && environment[name] !== '',
    ),
    ...(typeof environment.DAOYUAN_DEV_PORT_OFFSET === 'string'
      && environment.DAOYUAN_DEV_PORT_OFFSET !== ''
      ? ['DAOYUAN_DEV_PORT_OFFSET']
      : []),
    WORKSHOP_DEVELOPMENT_QUEUE_ACCOUNT_ID_VARIABLE,
    WORKSHOP_DEVELOPMENT_QUEUE_API_TOKEN_VARIABLE,
  ];
  return `${names.map((name) => {
    const value = nonEmptyValueSchema.parse(environment[name]);
    if (value.includes('\r') || value.includes('\n')) {
      throw new Error(`Cloudflare development variable is not dotenv-safe: ${name}`);
    }
    if (!value.includes("'")) return `${name}='${value}'`;
    if (!value.includes('"') && !value.includes('\\')) {
      return `${name}="${value}"`;
    }
    throw new Error(`Cloudflare development variable is not dotenv-safe: ${name}`);
  }).join('\n')}\n`;
}
