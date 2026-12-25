import 'server-only';

import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import { WORKSHOP_API_NO_STORE_HEADERS } from '@/app/workshop/api/_lib/http';
import {
  WorkshopRegistryProtocolSchemaVersion,
} from '@daoyuan/registry/domain/contracts';
import {
  workshopRegistryErrorCodeSchema,
} from '@daoyuan/registry/domain/errors';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import type { WorkshopHttpFailureOutcome } from '@daoyuan/workshop-observability/failure';

/** One exact release, named by its route. */
export const releaseParametersSchema = z.strictObject({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
});

const workshopRegistryTransportErrorCodeSchema = z.enum([
  'INVALID_REQUEST',
  'UNAUTHORIZED',
  'RATE_LIMITED',
  'NOT_FOUND',
  'SERVICE_UNAVAILABLE',
]);

const workshopRegistryHttpErrorSchemaV1 = createEnvelopeSchema(
  WorkshopRegistryProtocolSchemaVersion,
  z.object({
    code: workshopRegistryTransportErrorCodeSchema,
    message: z.string().min(1).max(256),
  }),
);

type WorkshopRegistryHttpErrorCode = z.infer<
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
      ...WORKSHOP_API_NO_STORE_HEADERS,
      ...Object.fromEntries(new Headers(headers)),
    },
  });
}

export function projectWorkshopRegistryHttpError(
  error: unknown,
): WorkshopHttpFailureOutcome {
  let code: WorkshopRegistryHttpErrorCode = 'SERVICE_UNAVAILABLE';
  const serviceCode = workshopRegistryErrorCodeSchema.safeParse(
    typeof error === 'object' && error !== null && 'code' in error
      ? error.code
      : null,
  );
  if (serviceCode.success && (
    serviceCode.data === 'INVALID_CURSOR'
    || serviceCode.data === 'CURSOR_QUERY_MISMATCH'
  )) {
    code = 'INVALID_REQUEST';
  }
  else if (serviceCode.success && (
    serviceCode.data === 'PACKAGE_NOT_FOUND'
    || serviceCode.data === 'RELEASE_NOT_FOUND'
    || serviceCode.data === 'PUBLISHER_NOT_FOUND'
  )) {
    code = 'NOT_FOUND';
  }
  const response = workshopRegistryHttpError(code);
  return Object.freeze({ response, code, status: response.status });
}
