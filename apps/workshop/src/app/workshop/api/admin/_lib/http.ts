import 'server-only';

import {
  WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
  WorkshopPublisherAdministrationError,
  workshopPublisherAdministrationErrorCodeSchema,
  type WorkshopPublisherAdministrationErrorCode,
} from '@daoyuan/workshop-governance/identity/domain';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';
import {
  workshopAdministrationAccessHttpErrorCode,
} from '@daoyuan/workshop-administration/server/http-access-error';
import {
  WORKSHOP_ADMIN_API_NO_STORE_HEADERS,
  workshopApiErrorMapping,
  workshopApiTransportErrorCodeSchema,
  workshopApiTransportErrors,
  type WorkshopApiErrorMapping,
} from '@/app/workshop/api/_lib/http';
import { rejectHiddenWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import type { WorkshopHttpFailureOutcome } from '@daoyuan/workshop-observability/failure';

const workshopPublisherAdminHttpErrorCodeSchema = z.union([
  workshopApiTransportErrorCodeSchema,
  workshopPublisherAdministrationErrorCodeSchema,
]);

const workshopPublisherAdminHttpErrorSchemaV1 = createEnvelopeSchema(
  WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
  z.object({
    code: workshopPublisherAdminHttpErrorCodeSchema,
    message: z.string().min(1).max(256),
    outcomeUnknown: z.literal(true).optional(),
  }),
);

type WorkshopPublisherAdminHttpErrorCode = z.infer<
  typeof workshopPublisherAdminHttpErrorCodeSchema
>;

const transportErrors = workshopApiTransportErrors('publisher administration', {
  UNSUPPORTED_MEDIA_TYPE: 'The Workshop publisher administration media type is not supported',
  FORBIDDEN: 'Workshop administration permission is required',
  NOT_FOUND: 'The requested Workshop administration resource does not exist',
  SERVICE_UNAVAILABLE: 'The Workshop publisher administration service is unavailable',
});

const administrationErrors = Object.freeze({
  PUBLISHER_NOT_FOUND: transportErrors.NOT_FOUND,
  ADMIN_STATE_CONFLICT: {
    message: 'The Workshop publisher state changed before this request',
    status: 409,
  },
  MUTATION_ID_CONFLICT: {
    message: 'The Workshop administration mutation ID is already in use',
    status: 409,
  },
  LAST_ACTIVE_ADMIN: {
    message: 'The last active Workshop administrator must be retained',
    status: 409,
  },
  ADMIN_DATA_INTEGRITY_FAILED: {
    message: 'The Workshop publisher administration data is unavailable',
    status: 503,
  },
} satisfies Record<WorkshopPublisherAdministrationErrorCode, WorkshopApiErrorMapping>);

export function workshopPublisherAdminHttpError(
  code: WorkshopPublisherAdminHttpErrorCode,
  outcomeUnknown = false,
): Response {
  const mapping = workshopApiErrorMapping(code, administrationErrors, transportErrors);
  return workshopBrowserJsonResponse(workshopPublisherAdminHttpErrorSchemaV1, {
    schemaVersion: WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
    data: { code, message: mapping.message, ...(outcomeUnknown ? { outcomeUnknown: true as const } : {}) },
  }, {
    status: mapping.status,
    headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS,
  });
}

/** The browser mutation boundary of the routes that answer with this envelope. */
export function rejectWorkshopPublisherAdminMutation(
  request: Request,
  environment: Readonly<Record<string, string | undefined>>,
  operation: string,
): Response | null {
  return rejectHiddenWorkshopBrowserMutation(
    request, environment, 'administration', operation, workshopPublisherAdminHttpError,
  );
}

export function projectWorkshopPublisherAdminHttpError(
  error: unknown,
): WorkshopHttpFailureOutcome {
  let code: WorkshopPublisherAdminHttpErrorCode = 'SERVICE_UNAVAILABLE';
  if (error instanceof WorkshopPublisherAdministrationError) {
    const parsed = workshopPublisherAdministrationErrorCodeSchema.safeParse(error.code);
    if (parsed.success) {
      code = parsed.data === 'PUBLISHER_NOT_FOUND' ? 'NOT_FOUND' : parsed.data;
    }
  }
  else {
    const accessCode = workshopAdministrationAccessHttpErrorCode(error);
    if (accessCode) code = accessCode;
  }
  const outcomeUnknown = error instanceof WorkshopMutationOutcomeUnknownError;
  const response = workshopPublisherAdminHttpError(code, outcomeUnknown);
  return Object.freeze({
    response, code, status: response.status, ...(outcomeUnknown ? { outcome: 'unknown' as const } : {}),
  });
}
