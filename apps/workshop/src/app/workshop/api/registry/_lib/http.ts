import 'server-only';

import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { WORKSHOP_API_NO_STORE_HEADERS } from '@/app/workshop/api/_lib/http';
import {
  WorkshopRegistryProtocolSchemaVersion,
  workshopRegistryErrorCodeSchema,
} from '@/modules/registry/domain';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';

const workshopRegistryTransportErrorCodeSchema = z.enum([
  'INVALID_REQUEST',
  'UNAUTHORIZED',
  'RATE_LIMITED',
  'NOT_FOUND',
  'SERVICE_UNAVAILABLE',
]);

export const workshopRegistryHttpErrorSchemaV1 = createEnvelopeSchema(
  WorkshopRegistryProtocolSchemaVersion,
  z.object({
    code: workshopRegistryTransportErrorCodeSchema,
    message: z.string().min(1).max(256),
  }),
);

export type WorkshopRegistryHttpErrorCode = z.infer<
  typeof workshopRegistryTransportErrorCodeSchema
>;

const errorMappings = Object.freeze({
  INVALID_REQUEST: ['The Workshop Registry request is invalid', 400],
  UNAUTHORIZED: ['A valid DaoYuan session is required', 401],
  RATE_LIMITED: ['The Workshop Registry request rate is limited', 429],
  NOT_FOUND: ['The requested Workshop Registry resource does not exist', 404],
  SERVICE_UNAVAILABLE: ['The Workshop Registry is temporarily unavailable', 503],
} as const satisfies Readonly<Record<
  WorkshopRegistryHttpErrorCode,
  readonly [message: string, status: number]
>>);

export const WORKSHOP_REGISTRY_NO_STORE_HEADERS = WORKSHOP_API_NO_STORE_HEADERS;

export function workshopRegistryHttpError(
  code: WorkshopRegistryHttpErrorCode,
  headers?: HeadersInit,
): Response {
  const [message, status] = errorMappings[code];
  return workshopBrowserJsonResponse(workshopRegistryHttpErrorSchemaV1, {
    schemaVersion: WorkshopRegistryProtocolSchemaVersion,
    data: { code, message },
  }, {
    status,
    headers: {
      ...WORKSHOP_REGISTRY_NO_STORE_HEADERS,
      ...Object.fromEntries(new Headers(headers)),
    },
  });
}

export function mapWorkshopRegistryHttpError(error: unknown): Response {
  const serviceCode = workshopRegistryErrorCodeSchema.safeParse(
    typeof error === 'object' && error !== null && 'code' in error
      ? error.code
      : null,
  );
  if (!serviceCode.success) {
    return workshopRegistryHttpError('SERVICE_UNAVAILABLE');
  }
  if (
    serviceCode.data === 'INVALID_CURSOR'
    || serviceCode.data === 'CURSOR_QUERY_MISMATCH'
  ) {
    return workshopRegistryHttpError('INVALID_REQUEST');
  }
  if (
    serviceCode.data === 'PACKAGE_NOT_FOUND'
    || serviceCode.data === 'RELEASE_NOT_FOUND'
    || serviceCode.data === 'PUBLISHER_NOT_FOUND'
  ) {
    return workshopRegistryHttpError('NOT_FOUND');
  }
  return workshopRegistryHttpError('SERVICE_UNAVAILABLE');
}
