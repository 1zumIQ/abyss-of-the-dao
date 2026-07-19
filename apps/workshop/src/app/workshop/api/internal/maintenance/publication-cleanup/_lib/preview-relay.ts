import 'server-only';

import { z } from 'zod';

import {
  workshopPublicationCleanupSummarySchemaV1,
  type WorkshopPublicationCleanupExecution,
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
const PUBLICATION_CLEANUP_MAINTENANCE_PATH = (
  '/workshop/api/internal/maintenance/publication-cleanup'
) as const;
const RELAY_TIMEOUT_MS = 240_000;
const RELAY_RESPONSE_MAX_BYTES = 32 * 1_024;

const previewOriginSchema = z.literal(WORKSHOP_PREVIEW_MAINTENANCE_ORIGIN);
export const workshopPublicationCleanupMaintenanceSecretSchema = z.string()
  .min(16)
  .max(256)
  .regex(/^[A-Za-z0-9_-]+$/u)
  .refine((value) => Buffer.from(value, 'base64url').toString('base64url') === value);
const previewProtectionBypassSecretSchema = z.string()
  .min(16)
  .max(1_024)
  .regex(/^[\x21-\x7e]+$/u);

type PreviewMaintenanceVariable =
  | typeof PREVIEW_MAINTENANCE_ORIGIN_VARIABLE
  | typeof PREVIEW_MAINTENANCE_SECRET_VARIABLE
  | typeof PREVIEW_PROTECTION_BYPASS_SECRET_VARIABLE
  | typeof CRON_SECRET_VARIABLE
  | typeof VERCEL_ENV_VARIABLE;

export class WorkshopPublicationCleanupPreviewRelayError extends Error {
  readonly code = 'WORKSHOP_PUBLICATION_CLEANUP_PREVIEW_RELAY_FAILED';

  constructor(readonly variableName?: PreviewMaintenanceVariable) {
    super('Workshop Preview publication cleanup relay failed');
    this.name = 'WorkshopPublicationCleanupPreviewRelayError';
  }
}
export type WorkshopPublicationCleanupPreviewRelay = () => Promise<
  WorkshopPublicationCleanupExecution
>;

export type CreateWorkshopPublicationCleanupPreviewRelayOptions = Readonly<{
  environment?: Readonly<Record<string, string | undefined>>;
  fetchImplementation?: typeof fetch;
}>;

type PreviewRelayConfiguration = Readonly<{
  endpointUrl: string;
  maintenanceSecret: string;
  protectionBypassSecret: string;
}>;

export function resolveWorkshopPublicationCleanupPreviewRelayConfiguration(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): PreviewRelayConfiguration {
  if (environment[VERCEL_ENV_VARIABLE] !== 'production') {
    throw new WorkshopPublicationCleanupPreviewRelayError(VERCEL_ENV_VARIABLE);
  }
  const origin = previewOriginSchema.safeParse(
    environment[PREVIEW_MAINTENANCE_ORIGIN_VARIABLE],
  );
  if (!origin.success) {
    throw new WorkshopPublicationCleanupPreviewRelayError(
      PREVIEW_MAINTENANCE_ORIGIN_VARIABLE,
    );
  }
  const maintenanceSecret = workshopPublicationCleanupMaintenanceSecretSchema.safeParse(
    environment[PREVIEW_MAINTENANCE_SECRET_VARIABLE],
  );
  if (!maintenanceSecret.success) {
    throw new WorkshopPublicationCleanupPreviewRelayError(
      PREVIEW_MAINTENANCE_SECRET_VARIABLE,
    );
  }
  const cronSecret = workshopPublicationCleanupMaintenanceSecretSchema.safeParse(
    environment[CRON_SECRET_VARIABLE],
  );
  if (!cronSecret.success) {
    throw new WorkshopPublicationCleanupPreviewRelayError(CRON_SECRET_VARIABLE);
  }
  const protectionBypassSecret = previewProtectionBypassSecretSchema.safeParse(
    environment[PREVIEW_PROTECTION_BYPASS_SECRET_VARIABLE],
  );
  if (!protectionBypassSecret.success) {
    throw new WorkshopPublicationCleanupPreviewRelayError(
      PREVIEW_PROTECTION_BYPASS_SECRET_VARIABLE,
    );
  }
  if (new Set([
    maintenanceSecret.data,
    cronSecret.data,
    protectionBypassSecret.data,
  ]).size !== 3) {
    throw new WorkshopPublicationCleanupPreviewRelayError();
  }

  return Object.freeze({
    endpointUrl: `${origin.data}${PUBLICATION_CLEANUP_MAINTENANCE_PATH}`,
    maintenanceSecret: maintenanceSecret.data,
    protectionBypassSecret: protectionBypassSecret.data,
  });
}

async function cancelResponse(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined);
}

async function readBoundedJson(response: Response): Promise<unknown> {
  if (!response.body) throw new WorkshopPublicationCleanupPreviewRelayError();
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
        throw new WorkshopPublicationCleanupPreviewRelayError();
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
    throw new WorkshopPublicationCleanupPreviewRelayError();
  }
}

export function createWorkshopPublicationCleanupPreviewRelay(
  options: CreateWorkshopPublicationCleanupPreviewRelayOptions = {},
): WorkshopPublicationCleanupPreviewRelay {
  const environment = options.environment ?? process.env;
  const fetchImplementation = options.fetchImplementation ?? fetch;
  return async () => {
    const configuration = (
      resolveWorkshopPublicationCleanupPreviewRelayConfiguration(environment)
    );
    let response: Response;
    try {
      response = await fetchImplementation(configuration.endpointUrl, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${configuration.maintenanceSecret}`,
          'x-vercel-protection-bypass': configuration.protectionBypassSecret,
        },
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(RELAY_TIMEOUT_MS),
      });
    } catch {
      throw new WorkshopPublicationCleanupPreviewRelayError();
    }
    const contentType = response.headers.get('content-type')
      ?.split(';', 1)[0]
      ?.trim()
      .toLowerCase();
    if (
      response.status !== 200
      || response.redirected
      || contentType !== 'application/json'
    ) {
      await cancelResponse(response);
      throw new WorkshopPublicationCleanupPreviewRelayError();
    }

    let parsed;
    try {
      parsed = workshopPublicationCleanupSummarySchemaV1.safeParse(
        await readBoundedJson(response),
      );
    } catch {
      throw new WorkshopPublicationCleanupPreviewRelayError();
    }
    if (
      !parsed.success
      || parsed.data.data.environment !== 'preview'
      || parsed.data.data.relayedPreview !== null
    ) {
      throw new WorkshopPublicationCleanupPreviewRelayError();
    }
    return parsed.data.data.local;
  };
}
