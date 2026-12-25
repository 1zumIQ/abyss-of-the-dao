import 'server-only';

import { classifyWorkshopAuthoringError } from '@/app/workshop/api/authoring/_lib/error-presentation';

import {
  createdNextVersionDraftSchemaV1,
  createdPackageDraftSchemaV1,
  deletedUnpublishedPackageSchemaV1,
} from '@daoyuan/editor/authoring/domain';
import {
  workshopAuthoringErrorCodeSchema,
  workshopAuthoringErrorPresentation,
} from '@daoyuan/editor/domain/contracts';
import { ownValue } from '@daoyuan/monitoring/failure-facts';
import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';
import {
  workshopBrowserJsonResponse,
  workshopValidatedBrowserJsonResponse,
} from '@daoyuan/workshop-client/server/browser-json';
import type { WorkshopHttpFailureOutcome } from '@daoyuan/workshop-observability/failure';
import type { SanitizedWorkshopError } from '@daoyuan/workshop-observability/failure/contract';

import {
  WORKSHOP_API_NO_STORE_HEADERS,
  workshopApiErrorMapping,
  workshopApiTransportErrorCodeSchema,
  workshopApiTransportErrors,
} from '../../_lib/http';

export const WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION = 1 as const;

const authoringTransportErrorCodeSchema = z.union([
  workshopApiTransportErrorCodeSchema,
  z.enum([
    'DRAFT_DIFF_UNAVAILABLE',
    'DRAFT_RESOLUTION_PREVIEW_UNAVAILABLE',
  ]),
]);

const workshopAuthoringHttpErrorCodeSchema = z.union([
  authoringTransportErrorCodeSchema,
  workshopAuthoringErrorCodeSchema,
]);

export const workshopCreatedPackageDraftHttpResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  createdPackageDraftSchemaV1,
);

export const workshopCreatedNextVersionDraftHttpResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  createdNextVersionDraftSchemaV1,
);

export const workshopDeletedUnpublishedPackageHttpResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  deletedUnpublishedPackageSchemaV1,
);

const workshopAuthoringHttpErrorSchemaV1 = createEnvelopeSchema(
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  z.object({
    code: workshopAuthoringHttpErrorCodeSchema,
    message: z.string().min(1).max(256),
  }),
);

type WorkshopAuthoringHttpErrorCode = z.infer<
  typeof workshopAuthoringHttpErrorCodeSchema
>;

const transportErrors = workshopApiTransportErrors('authoring');

const authoringErrors = Object.freeze({
  ...workshopAuthoringErrorPresentation,
  DRAFT_DIFF_UNAVAILABLE: {
    status: 422,
    message: 'The Workshop draft must be valid before it can be compared',
  },
  DRAFT_RESOLUTION_PREVIEW_UNAVAILABLE: {
    status: 422,
    message: 'The Workshop draft must contain valid package and relation data before it can be resolved',
  },
});

export function workshopAuthoringHttpError(
  code: WorkshopAuthoringHttpErrorCode,
): Response {
  const { message, status } = workshopApiErrorMapping(code, authoringErrors, transportErrors);
  return workshopBrowserJsonResponse(workshopAuthoringHttpErrorSchemaV1, {
    schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
    data: { code, message },
  }, {
    status,
    headers: WORKSHOP_API_NO_STORE_HEADERS,
  });
}

export function workshopAuthoringHttpFailure(
  code: WorkshopAuthoringHttpErrorCode,
): WorkshopHttpFailureOutcome {
  const response = workshopAuthoringHttpError(code);
  return Object.freeze({ response, code, status: response.status });
}

const checkLabelSchema = z.string().min(1).max(64).regex(/^[A-Za-z0-9_]+$/u);
const authoringCheckSchema = z.object({
  reason: checkLabelSchema,
  expected: z.record(checkLabelSchema, z.unknown()),
  observed: z.record(checkLabelSchema, z.unknown()),
});
const checkCounterSchema = z.number().int().nonnegative().safe();
const MAX_CHECK_COUNTERS = 16;

/**
 * The fixed reason and integer operands of a rejected Draft comparison, from the
 * error or the causes its report covers. Hash operands stay on the error for the
 * exception record.
 * A malformed error yields no projection rather than breaking the error boundary.
 */
function projectAuthoringCheck(error: unknown): SanitizedWorkshopError | undefined {
  try {
    let current = error;
    for (let depth = 0; depth <= REPORTED_FAILURE_LIMITS.causes && current instanceof Error; depth += 1) {
      const parsed = authoringCheckSchema.safeParse(ownValue(current, 'check'));
      if (parsed.success) {
        const entries: [string, number][] = [];
        for (const side of ['expected', 'observed'] as const) {
          for (const [name, value] of Object.entries(parsed.data[side])) {
            const counter = checkCounterSchema.safeParse(value);
            if (counter.success) entries.push([`${side}_${name}`, counter.data]);
          }
        }
        const counters: Record<string, number> = Object.fromEntries(
          entries.slice(0, MAX_CHECK_COUNTERS),
        );
        return {
          kind: 'WorkshopAuthoringCheck',
          reason: parsed.data.reason,
          ...(Object.keys(counters).length === 0 ? {} : { counters }),
        };
      }
      current = ownValue(current, 'cause');
    }
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Hostile proxies or accessors inside a check must not replace the failure response; the response keeps its generic projection.
  } catch {}
  return undefined;
}

export function projectWorkshopAuthoringHttpError(
  error: unknown,
): WorkshopHttpFailureOutcome {
  const errorProjection = projectAuthoringCheck(error);
  const outcome = workshopAuthoringHttpFailure(classifyWorkshopAuthoringError(error));
  return errorProjection === undefined ? outcome : Object.freeze({ ...outcome, errorProjection });
}

export function workshopAuthoringDataResponse<Data>(
  dataSchema: z.ZodType<Data>,
  data: unknown,
  status = 200,
): Response {
  const responseSchema = createEnvelopeSchema(
    WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
    dataSchema,
  );
  return workshopBrowserJsonResponse(responseSchema, {
    schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
    data,
  }, {
    status,
    headers: WORKSHOP_API_NO_STORE_HEADERS,
  });
}

/** Responds with a versioned codec's current envelope, as the codec encodes it. */
export function workshopAuthoringEnvelopeResponse<Data>(
  codec: Readonly<{ encode: (data: Data) => unknown }>,
  data: Data,
): Response {
  return workshopValidatedBrowserJsonResponse(codec.encode(data), {
    headers: WORKSHOP_API_NO_STORE_HEADERS,
  });
}
