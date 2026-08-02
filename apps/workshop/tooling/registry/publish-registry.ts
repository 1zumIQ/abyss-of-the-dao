import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type * as NextEnv from '@next/env';
import { z } from 'zod';

import {
  platformProviderSchema,
  type PlatformProvider,
} from '@daoyuan/schema/platform-provider';

import {
  workshopRegistryMaintenanceSummaryCodec,
  workshopRegistryMaintenanceSummarySchemaV2,
  type WorkshopRegistryMaintenanceExecution,
} from '@/modules/registry/domain';
import {
  workshopMaintenanceProtectionBypassSecretSchema,
  workshopMaintenanceSecretSchema,
} from '@/platform/maintenance';
import { readCloudflareDeploymentInput } from '../environment/cloudflare-environment';

const { loadEnvConfig } = createRequire(import.meta.url)('@next/env') as typeof NextEnv;
const workshopAppRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const maintenancePath = '/workshop/api/internal/maintenance/registry';

export const workshopRegistryPublishTargetSchema = z.enum(['prod', 'preview']);
export type WorkshopRegistryPublishTarget = z.infer<
  typeof workshopRegistryPublishTargetSchema
>;

const targetLabels = Object.freeze({ prod: 'Production', preview: 'Preview' });
const targetOrigins = Object.freeze({
  cloudflare: Object.freeze({
    prod: 'https://cf.daoyuan.mayuworld.com',
    preview: 'https://preview.cf.daoyuan.mayuworld.com',
  }),
  vercel: Object.freeze({
    prod: 'https://workshop.daoyuan.mayuworld.com',
    preview: 'https://preview.workshop.daoyuan.mayuworld.com',
  }),
} satisfies Readonly<Record<PlatformProvider, Readonly<Record<
  WorkshopRegistryPublishTarget,
  string
>>>>);

type WorkshopRegistryPublishConfiguration = Readonly<{
  target: WorkshopRegistryPublishTarget;
  provider: PlatformProvider;
  endpointUrl: string;
  maintenanceSecret: string;
  protectionBypassSecret: string | null;
}>;

function fail(message: string): never {
  throw new Error(`Workshop Registry publication ${message}`);
}

export function parseWorkshopRegistryPublishTarget(
  arguments_: readonly string[],
): WorkshopRegistryPublishTarget {
  if (arguments_.length !== 1) return fail('requires one prod or preview target');
  const target = workshopRegistryPublishTargetSchema.safeParse(arguments_[0]);
  if (!target.success) return fail('requires one prod or preview target');
  return target.data;
}

export function resolveWorkshopRegistryPublishConfiguration(
  target: WorkshopRegistryPublishTarget,
  provider: PlatformProvider,
  environment: Readonly<Record<string, string | undefined>>,
): WorkshopRegistryPublishConfiguration {
  const secretVariable = target === 'prod'
    ? 'CRON_SECRET'
    : 'DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET';
  const maintenanceSecret = workshopMaintenanceSecretSchema.safeParse(
    environment[secretVariable],
  );
  const protectionBypassSecret = provider === 'vercel' && target === 'preview'
    ? workshopMaintenanceProtectionBypassSecretSchema.safeParse(
        environment.DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET,
      )
    : null;
  if (
    !maintenanceSecret.success
    || (protectionBypassSecret !== null && !protectionBypassSecret.success)
  ) {
    return fail(`${target} credentials are invalid`);
  }
  return Object.freeze({
    target,
    provider,
    endpointUrl: `${targetOrigins[provider][target]}${maintenancePath}`,
    maintenanceSecret: maintenanceSecret.data,
    protectionBypassSecret: protectionBypassSecret?.data ?? null,
  });
}

export async function publishWorkshopRegistry(
  configuration: WorkshopRegistryPublishConfiguration,
  fetchImplementation: typeof fetch = fetch,
): Promise<z.infer<typeof workshopRegistryMaintenanceSummarySchemaV2>> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${configuration.maintenanceSecret}`,
  };
  if (configuration.protectionBypassSecret !== null) {
    headers['x-vercel-protection-bypass'] = configuration.protectionBypassSecret;
  }

  let response: Response;
  try {
    response = await fetchImplementation(configuration.endpointUrl, {
      method: 'GET',
      headers,
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(300_000),
    });
  } catch {
    return fail(`${configuration.target} request failed`);
  }
  const contentType = response.headers.get('content-type')
    ?.split(';', 1)[0]
    ?.trim()
    .toLowerCase();
  if (response.status !== 200 || response.redirected || contentType !== 'application/json') {
    await response.body?.cancel().catch(() => undefined);
    return fail(`${configuration.target} request failed with HTTP ${response.status}`);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return fail(`${configuration.target} response is invalid`);
  }
  const decoded = workshopRegistryMaintenanceSummaryCodec.safeDecode(payload);
  if (!decoded.success) return fail(`${configuration.target} response is invalid`);

  const expectedEnvironment = configuration.target === 'prod' ? 'production' : 'preview';
  const expectsPreviewRelay = configuration.provider === 'vercel'
    && configuration.target === 'prod';
  if (
    decoded.data.data.environment !== expectedEnvironment
    || (expectsPreviewRelay && decoded.data.data.relayedPreview === null)
    || (!expectsPreviewRelay && decoded.data.data.relayedPreview !== null)
  ) {
    return fail(`${configuration.target} response target is invalid`);
  }
  return decoded.data;
}

export function formatWorkshopRegistryMaintenanceExecution(
  label: string,
  execution: WorkshopRegistryMaintenanceExecution,
): string {
  const drained = execution.initialDrain.succeededCount > 0
    ? `; drained ${execution.initialDrain.succeededCount} queued change(s)`
    : '';
  const backlog = execution.initialDrain.hasMore ? '; more queued' : '';
  return execution.action.kind === 'none'
    ? `${label}: no publication (${execution.action.reason})${drained}${backlog}`
    : `${label}: generation ${execution.action.generation} (${execution.action.kind}, ${execution.action.recovery})${drained}${backlog}`;
}

async function main(): Promise<void> {
  const target = parseWorkshopRegistryPublishTarget(process.argv.slice(2));
  const provider = platformProviderSchema.parse(
    process.env.DAOYUAN_WORKSHOP_PLATFORM_PROVIDER,
  );
  const environment = provider === 'cloudflare'
    ? (await readCloudflareDeploymentInput(
      workshopAppRoot,
      target === 'prod' ? 'production' : 'preview',
      process.env,
    )).runtimeSecrets
    : (() => {
      loadEnvConfig(workshopAppRoot, true, console, true);
      return process.env;
    })();
  const response = await publishWorkshopRegistry(
    resolveWorkshopRegistryPublishConfiguration(target, provider, environment),
  );
  console.log(formatWorkshopRegistryMaintenanceExecution(
    targetLabels[target],
    response.data.local,
  ));
  if (response.data.relayedPreview !== null) {
    console.log(formatWorkshopRegistryMaintenanceExecution(
      targetLabels.preview,
      response.data.relayedPreview,
    ));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Workshop Registry publication failed');
    process.exitCode = 1;
  });
}
