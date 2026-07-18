import 'server-only';

import { z } from 'zod';

import {
  workshopAssetMaintenanceSummarySchemaV1,
  type WorkshopAssetMaintenanceExecution,
} from './contracts';

const PREVIEW_MAINTENANCE_ORIGIN_VARIABLE = 'WORKSHOP_PREVIEW_MAINTENANCE_ORIGIN' as const;
const PREVIEW_MAINTENANCE_SECRET_VARIABLE = (
  'DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET'
) as const;
const PREVIEW_PROTECTION_BYPASS_SECRET_VARIABLE = (
  'DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET'
) as const;
const CRON_SECRET_VARIABLE = 'CRON_SECRET' as const;
const VERCEL_ENV_VARIABLE = 'VERCEL_ENV' as const;
const WORKSHOP_PREVIEW_MAINTENANCE_ORIGIN = (
  'https://preview.workshop.daoyuan.mayuworld.com'
) as const;
const MAINTENANCE_PATH = '/workshop/api/internal/maintenance/assets';
const RELAY_TIMEOUT_MS = 240_000;
const RELAY_RESPONSE_MAX_BYTES = 32 * 1_024;

const previewOriginSchema = z.literal(WORKSHOP_PREVIEW_MAINTENANCE_ORIGIN);
export const workshopPreviewMaintenanceSecretSchema = z.string()
  .min(16)
  .max(256)
  .regex(/^[A-Za-z0-9_-]+$/u)
  .refine((value) => Buffer.from(value, 'base64url').toString('base64url') === value);
const workshopPreviewProtectionBypassSecretSchema = z.string()
  .min(16)
  .max(1_024)
  // Vercel issues this as an opaque header value; do not assume a Base64URL format.
  .regex(/^[\x21-\x7e]+$/u);

type PreviewMaintenanceVariable =
  | typeof PREVIEW_MAINTENANCE_ORIGIN_VARIABLE
  | typeof PREVIEW_MAINTENANCE_SECRET_VARIABLE
  | typeof PREVIEW_PROTECTION_BYPASS_SECRET_VARIABLE
  | typeof CRON_SECRET_VARIABLE
  | typeof VERCEL_ENV_VARIABLE;

export class WorkshopPreviewMaintenanceRelayError extends Error {
  readonly code = 'WORKSHOP_PREVIEW_MAINTENANCE_RELAY_FAILED';

  constructor(readonly variableName?: PreviewMaintenanceVariable) {
    super('Workshop Preview asset maintenance relay failed');
    this.name = 'WorkshopPreviewMaintenanceRelayError';
  }
}

export type WorkshopPreviewMaintenanceRelay = () => Promise<
  WorkshopAssetMaintenanceExecution
>;

export type CreateWorkshopPreviewMaintenanceRelayOptions = Readonly<{
  environment?: Readonly<Record<string, string | undefined>>;
  fetchImplementation?: typeof fetch;
}>;

type PreviewRelayConfiguration = Readonly<{
  endpointUrl: string;
  maintenanceSecret: string;
  protectionBypassSecret: string;
}>;

export function resolveWorkshopPreviewMaintenanceRelayConfiguration(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): PreviewRelayConfiguration {
  if (environment[VERCEL_ENV_VARIABLE] !== 'production') {
    throw new WorkshopPreviewMaintenanceRelayError(VERCEL_ENV_VARIABLE);
  }
  const parsedOrigin = previewOriginSchema.safeParse(
    environment[PREVIEW_MAINTENANCE_ORIGIN_VARIABLE],
  );
  if (!parsedOrigin.success) {
    throw new WorkshopPreviewMaintenanceRelayError(PREVIEW_MAINTENANCE_ORIGIN_VARIABLE);
  }
  const maintenanceSecret = workshopPreviewMaintenanceSecretSchema.safeParse(
    environment[PREVIEW_MAINTENANCE_SECRET_VARIABLE],
  );
  if (!maintenanceSecret.success) {
    throw new WorkshopPreviewMaintenanceRelayError(PREVIEW_MAINTENANCE_SECRET_VARIABLE);
  }
  const cronSecret = workshopPreviewMaintenanceSecretSchema.safeParse(
    environment[CRON_SECRET_VARIABLE],
  );
  if (!cronSecret.success) {
    throw new WorkshopPreviewMaintenanceRelayError(CRON_SECRET_VARIABLE);
  }

  const protectionBypassSecret = workshopPreviewProtectionBypassSecretSchema.safeParse(
    environment[PREVIEW_PROTECTION_BYPASS_SECRET_VARIABLE],
  );
  if (!protectionBypassSecret.success) {
    throw new WorkshopPreviewMaintenanceRelayError(
      PREVIEW_PROTECTION_BYPASS_SECRET_VARIABLE,
    );
  }
  const configuredSecrets = [
    cronSecret.data,
    maintenanceSecret.data,
    protectionBypassSecret.data,
  ];
  if (new Set(configuredSecrets).size !== configuredSecrets.length) {
    throw new WorkshopPreviewMaintenanceRelayError();
  }

  return Object.freeze({
    endpointUrl: `${parsedOrigin.data}${MAINTENANCE_PATH}`,
    maintenanceSecret: maintenanceSecret.data,
    protectionBypassSecret: protectionBypassSecret.data,
  });
}

async function cancelResponse(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined);
}

async function readBoundedJson(response: Response): Promise<unknown> {
  if (!response.body) throw new WorkshopPreviewMaintenanceRelayError();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > RELAY_RESPONSE_MAX_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new WorkshopPreviewMaintenanceRelayError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)) as unknown;
  } catch {
    throw new WorkshopPreviewMaintenanceRelayError();
  }
}

export function createWorkshopPreviewMaintenanceRelay(
  options: CreateWorkshopPreviewMaintenanceRelayOptions = {},
): WorkshopPreviewMaintenanceRelay {
  const environment = options.environment ?? process.env;
  const fetchImplementation = options.fetchImplementation ?? fetch;
  return async () => {
    const configuration = resolveWorkshopPreviewMaintenanceRelayConfiguration(environment);
    const headers = new Headers({
      Accept: 'application/json',
      Authorization: `Bearer ${configuration.maintenanceSecret}`,
    });
    headers.set('x-vercel-protection-bypass', configuration.protectionBypassSecret);

    let response: Response;
    try {
      response = await fetchImplementation(configuration.endpointUrl, {
        method: 'GET',
        headers,
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(RELAY_TIMEOUT_MS),
      });
    } catch {
      throw new WorkshopPreviewMaintenanceRelayError();
    }
    const contentType = response.headers.get('content-type')?.split(';', 1)[0]?.trim()
      .toLowerCase();
    if (
      response.status !== 200
      || response.redirected
      || contentType !== 'application/json'
    ) {
      await cancelResponse(response);
      throw new WorkshopPreviewMaintenanceRelayError();
    }

    let parsed;
    try {
      parsed = workshopAssetMaintenanceSummarySchemaV1.safeParse(
        await readBoundedJson(response),
      );
    } catch {
      throw new WorkshopPreviewMaintenanceRelayError();
    }
    if (
      !parsed.success
      || parsed.data.data.environment !== 'preview'
      || parsed.data.data.relayedPreview !== null
    ) {
      throw new WorkshopPreviewMaintenanceRelayError();
    }
    return parsed.data.data.local;
  };
}
