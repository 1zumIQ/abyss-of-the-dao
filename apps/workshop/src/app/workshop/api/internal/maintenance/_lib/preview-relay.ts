import 'server-only';

import { z } from 'zod';

import { workshopMaintenanceSecretSchema } from './transport';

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
const RELAY_TIMEOUT_MS = 240_000;
const RELAY_RESPONSE_MAX_BYTES = 32 * 1_024;

const previewOriginSchema = z.literal(WORKSHOP_PREVIEW_MAINTENANCE_ORIGIN);
const previewProtectionBypassSecretSchema = z.string()
  .min(16)
  .max(1_024)
  .regex(/^[\x21-\x7e]+$/u);
const maintenanceEndpointPathSchema = z.string().regex(
  /^\/workshop\/api\/internal\/maintenance\/[a-z0-9]+(?:-[a-z0-9]+)*$/u,
);

export type WorkshopPreviewMaintenanceVariable =
  | typeof PREVIEW_MAINTENANCE_ORIGIN_VARIABLE
  | typeof PREVIEW_MAINTENANCE_SECRET_VARIABLE
  | typeof PREVIEW_PROTECTION_BYPASS_SECRET_VARIABLE
  | typeof CRON_SECRET_VARIABLE
  | typeof VERCEL_ENV_VARIABLE;

export type WorkshopPreviewMaintenanceRelayConfiguration = Readonly<{
  endpointUrl: string;
  maintenanceSecret: string;
  protectionBypassSecret: string;
}>;

type WorkshopPreviewMaintenanceRelayErrorFactory = (
  variableName?: WorkshopPreviewMaintenanceVariable,
) => Error;

type WorkshopPreviewMaintenanceRelayOptions<ResponsePayload, Execution> = Readonly<{
  endpointPath: string;
  responseSchema: z.ZodType<ResponsePayload>;
  projectPreviewExecution: (response: ResponsePayload) => Execution;
  createError: WorkshopPreviewMaintenanceRelayErrorFactory;
  environment?: Readonly<Record<string, string | undefined>>;
  fetchImplementation?: typeof fetch;
}>;

export function resolveWorkshopPreviewMaintenanceRelayConfiguration(
  environment: Readonly<Record<string, string | undefined>>,
  endpointPath: string,
  createError: WorkshopPreviewMaintenanceRelayErrorFactory,
): WorkshopPreviewMaintenanceRelayConfiguration {
  if (environment[VERCEL_ENV_VARIABLE] !== 'production') {
    throw createError(VERCEL_ENV_VARIABLE);
  }
  const origin = previewOriginSchema.safeParse(
    environment[PREVIEW_MAINTENANCE_ORIGIN_VARIABLE],
  );
  if (!origin.success) {
    throw createError(PREVIEW_MAINTENANCE_ORIGIN_VARIABLE);
  }
  const maintenanceSecret = workshopMaintenanceSecretSchema.safeParse(
    environment[PREVIEW_MAINTENANCE_SECRET_VARIABLE],
  );
  if (!maintenanceSecret.success) {
    throw createError(PREVIEW_MAINTENANCE_SECRET_VARIABLE);
  }
  const cronSecret = workshopMaintenanceSecretSchema.safeParse(
    environment[CRON_SECRET_VARIABLE],
  );
  if (!cronSecret.success) {
    throw createError(CRON_SECRET_VARIABLE);
  }
  const protectionBypassSecret = previewProtectionBypassSecretSchema.safeParse(
    environment[PREVIEW_PROTECTION_BYPASS_SECRET_VARIABLE],
  );
  if (!protectionBypassSecret.success) {
    throw createError(PREVIEW_PROTECTION_BYPASS_SECRET_VARIABLE);
  }
  const path = maintenanceEndpointPathSchema.safeParse(endpointPath);
  if (!path.success) throw createError();
  if (new Set([
    maintenanceSecret.data,
    cronSecret.data,
    protectionBypassSecret.data,
  ]).size !== 3) {
    throw createError();
  }

  return Object.freeze({
    endpointUrl: `${origin.data}${path.data}`,
    maintenanceSecret: maintenanceSecret.data,
    protectionBypassSecret: protectionBypassSecret.data,
  });
}

async function cancelResponse(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined);
}

function contentLengthExceedsLimit(value: string | null): boolean {
  if (!value || !/^\d+$/u.test(value.trim())) return false;
  try {
    return BigInt(value.trim()) > BigInt(RELAY_RESPONSE_MAX_BYTES);
  } catch {
    return true;
  }
}

async function readBoundedJson(
  response: Response,
  createError: WorkshopPreviewMaintenanceRelayErrorFactory,
): Promise<unknown> {
  if (
    !response.body
    || contentLengthExceedsLimit(response.headers.get('content-length'))
  ) {
    await cancelResponse(response);
    throw createError();
  }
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
        throw createError();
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
    throw createError();
  }
}

export function createWorkshopPreviewMaintenanceRelay<ResponsePayload, Execution>(
  options: WorkshopPreviewMaintenanceRelayOptions<ResponsePayload, Execution>,
): () => Promise<Execution> {
  const environment = options.environment ?? process.env;
  const fetchImplementation = options.fetchImplementation ?? fetch;
  return async () => {
    const configuration = resolveWorkshopPreviewMaintenanceRelayConfiguration(
      environment,
      options.endpointPath,
      options.createError,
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
      throw options.createError();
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
      throw options.createError();
    }

    try {
      const responsePayload = options.responseSchema.parse(
        await readBoundedJson(response, options.createError),
      );
      return options.projectPreviewExecution(responsePayload);
    } catch {
      throw options.createError();
    }
  };
}
