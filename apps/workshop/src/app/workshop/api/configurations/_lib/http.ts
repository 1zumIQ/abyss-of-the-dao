import 'server-only';

import { z } from 'zod';

import {
  WORKSHOP_API_NO_STORE_HEADERS,
  parseWorkshopJson,
  type ParsedWorkshopJson,
  type WorkshopJsonParseOptions,
} from '@/app/workshop/api/_lib/http';
import {
  MAX_WORKSHOP_CONFIGURATION_BYTES,
  WorkshopConfigurationProtocolSchemaVersion,
  workshopConfigurationErrorResponseEnvelopeSchemaV1,
  WorkshopConfigurationError,
  type WorkshopConfigurationHttpErrorCode,
} from '@/modules/configuration/domain';
import { WorkshopIdentityError } from '@/modules/identity/domain';
import type { ResolverIssueV1 } from '@/modules/resolution/domain';
import {
  WorkshopBrowserJsonResponseTooLargeError,
  workshopBrowserJsonResponse,
} from '@/platform/browser-json';

type ErrorMapping = Readonly<{ status: number; message: string }>;
const mappings: Readonly<Record<WorkshopConfigurationHttpErrorCode, ErrorMapping>> = {
  INVALID_REQUEST: { status: 400, message: 'The Workshop configuration request is invalid' },
  PAYLOAD_TOO_LARGE: { status: 413, message: 'The Workshop configuration request is too large' },
  UNSUPPORTED_MEDIA_TYPE: { status: 415, message: 'The Workshop configuration media type is not supported' },
  AUTHENTICATION_REQUIRED: { status: 401, message: 'A verified Discord session is required' },
  FORBIDDEN: { status: 403, message: 'The Workshop configuration operation is not permitted' },
  NOT_FOUND: { status: 404, message: 'The requested Workshop configuration endpoint does not exist' },
  SERVICE_UNAVAILABLE: { status: 503, message: 'The Workshop configuration service is temporarily unavailable' },
  CONFIGURATION_NOT_FOUND: { status: 404, message: 'The requested Workshop configuration does not exist' },
  CONFIGURATION_REVISION_CONFLICT: { status: 409, message: 'The Workshop configuration revision is stale' },
  CONFIGURATION_REVISION_EXHAUSTED: { status: 409, message: 'The Workshop configuration can no longer be changed' },
  CONFIGURATION_QUOTA_EXCEEDED: { status: 409, message: 'The Workshop configuration profile quota has been reached' },
  CONFIGURATION_RESPONSE_TOO_LARGE: { status: 422, message: 'The Workshop configuration is too large to present safely' },
  CONFIGURATION_LIST_CURSOR_INVALID: { status: 400, message: 'The Workshop configuration cursor is invalid' },
  CONFIGURATION_DATA_INVALID: { status: 503, message: 'The Workshop configuration data is unavailable' },
  CONFIGURATION_RESOLUTION_FAILED: { status: 422, message: 'The Workshop configuration has unresolved dependencies or conflicts' },
  CONFIGURATION_CORE_IMMUTABLE: { status: 409, message: 'Core versions require independent Workshop configurations' },
  UPGRADE_TARGET_INVALID: { status: 422, message: 'The requested Workshop package cannot be upgraded' },
  UPGRADE_PLAN_EMPTY: { status: 409, message: 'The requested Workshop upgrade has no changes' },
  UPGRADE_PLAN_STALE: { status: 409, message: 'The Workshop upgrade plan is stale' },
};

export const WORKSHOP_CONFIGURATION_NO_STORE_HEADERS = WORKSHOP_API_NO_STORE_HEADERS;
export const WORKSHOP_CONFIGURATION_PATCH_JSON_MAX_BYTES =
  MAX_WORKSHOP_CONFIGURATION_BYTES + (4 * 1024);

export function workshopConfigurationHttpError(
  code: WorkshopConfigurationHttpErrorCode,
  options: Readonly<{
    status?: number;
    issues?: readonly ResolverIssueV1[];
    currentRevision?: number;
  }> = {},
): Response {
  const mapping = mappings[code] ?? mappings.SERVICE_UNAVAILABLE;
  const response = {
    schemaVersion: WorkshopConfigurationProtocolSchemaVersion,
    data: {
      code,
      message: mapping.message,
      issues: options.issues ?? [],
      ...(options.currentRevision === undefined
        ? {}
        : { currentRevision: options.currentRevision }),
    },
  };
  try {
    return workshopBrowserJsonResponse(
      workshopConfigurationErrorResponseEnvelopeSchemaV1,
      response,
      {
        status: options.status ?? mapping.status,
        headers: WORKSHOP_CONFIGURATION_NO_STORE_HEADERS,
      },
    );
  } catch (error) {
    if (!(error instanceof WorkshopBrowserJsonResponseTooLargeError)) throw error;
    return workshopBrowserJsonResponse(
      workshopConfigurationErrorResponseEnvelopeSchemaV1,
      {
        schemaVersion: WorkshopConfigurationProtocolSchemaVersion,
        data: {
          code: 'SERVICE_UNAVAILABLE',
          message: mappings.SERVICE_UNAVAILABLE.message,
          issues: [],
        },
      },
      {
        status: mappings.SERVICE_UNAVAILABLE.status,
        headers: WORKSHOP_CONFIGURATION_NO_STORE_HEADERS,
      },
    );
  }
}

export function mapWorkshopConfigurationHttpError(error: unknown): Response {
  if (error instanceof WorkshopConfigurationError) {
    return workshopConfigurationHttpError(error.code, {
      issues: error.code === 'CONFIGURATION_RESOLUTION_FAILED' ? error.issues : [],
      currentRevision: error.currentRevision,
    });
  }
  if (error instanceof WorkshopIdentityError) {
    if (error.code === 'AUTHENTICATION_REQUIRED') {
      return workshopConfigurationHttpError('AUTHENTICATION_REQUIRED');
    }
    if (error.code === 'PROFILE_BANNED' || error.code === 'FORBIDDEN') {
      return workshopConfigurationHttpError('FORBIDDEN');
    }
  }
  return workshopConfigurationHttpError('SERVICE_UNAVAILABLE');
}

export function parseWorkshopConfigurationJson<Value>(
  request: Request,
  schema: z.ZodType<Value>,
  options: WorkshopJsonParseOptions = {},
): Promise<ParsedWorkshopJson<Value>> {
  return parseWorkshopJson(request, schema, options);
}
