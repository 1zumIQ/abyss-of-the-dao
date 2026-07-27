import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type * as NextEnv from '@next/env';
import { z } from 'zod';

import {
  workshopRegistryMaintenanceSummaryCodec,
  workshopRegistryMaintenanceSummarySchemaV2,
  type WorkshopRegistryMaintenanceExecution,
} from '@/modules/registry/domain';
import {
  workshopMaintenanceProtectionBypassSecretSchema,
  workshopMaintenanceSecretSchema,
} from '@/platform/maintenance';

const { loadEnvConfig } = createRequire(import.meta.url)('@next/env') as typeof NextEnv;
const workshopAppRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const maintenancePath = '/workshop/api/internal/maintenance/registry';

export const workshopRegistryPublishTargetSchema = z.enum(['prod', 'preview']);
export type WorkshopRegistryPublishTarget = z.infer<
  typeof workshopRegistryPublishTargetSchema
>;

const targets = Object.freeze({
  prod: Object.freeze({
    label: 'Production',
    endpointUrl: `https://workshop.daoyuan.mayuworld.com${maintenancePath}`,
    secretVariable: 'CRON_SECRET',
  }),
  preview: Object.freeze({
    label: 'Preview',
    endpointUrl: `https://preview.workshop.daoyuan.mayuworld.com${maintenancePath}`,
    secretVariable: 'DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET',
  }),
} as const);

type WorkshopRegistryPublishConfiguration = Readonly<{
  target: WorkshopRegistryPublishTarget;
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
  environment: Readonly<Record<string, string | undefined>>,
): WorkshopRegistryPublishConfiguration {
  const targetConfig = targets[target];
  const maintenanceSecret = workshopMaintenanceSecretSchema.safeParse(
    environment[targetConfig.secretVariable],
  );
  const protectionBypassSecret = target === 'preview'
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
    endpointUrl: targetConfig.endpointUrl,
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
  if (
    decoded.data.data.environment !== expectedEnvironment
    || (configuration.target === 'prod' && decoded.data.data.relayedPreview === null)
    || (configuration.target === 'preview' && decoded.data.data.relayedPreview !== null)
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
  loadEnvConfig(workshopAppRoot, true, console, true);
  const target = parseWorkshopRegistryPublishTarget(process.argv.slice(2));
  const response = await publishWorkshopRegistry(
    resolveWorkshopRegistryPublishConfiguration(target, process.env),
  );
  console.log(formatWorkshopRegistryMaintenanceExecution(
    targets[target].label,
    response.data.local,
  ));
  if (response.data.relayedPreview !== null) {
    console.log(formatWorkshopRegistryMaintenanceExecution(
      targets.preview.label,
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
