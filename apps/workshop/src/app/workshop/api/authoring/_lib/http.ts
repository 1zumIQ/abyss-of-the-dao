import 'server-only';

import {
  classifyWorkshopAuthoringError,
  workshopAuthoringErrorPresentation,
} from '@/app/workshop/api/authoring/_lib/error-presentation';

import {
  createdDraftEntrySchemaV1,
} from '@daoyuan/editor/domain/entry-mutations';
import {
  createdNextVersionDraftSchemaV1,
  createdPackageDraftSchemaV1,
  deletedUnpublishedPackageSchemaV1,
  workshopAuthoringDashboardSchemaV1,
  type WorkshopAuthoringDashboardV1,
} from '@daoyuan/editor/authoring/domain';
import {
  savedAuthoringDraftSchemaV1,
  workshopAuthoringErrorCodeSchema,
} from '@daoyuan/editor/domain/contracts';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import type {
  SanitizedWorkshopError,
  WorkshopHttpFailureOutcome,
} from '@daoyuan/workshop-observability/failure';

import {
  WORKSHOP_API_NO_STORE_HEADERS,
  workshopApiErrorMapping,
  workshopApiTransportErrorCodeSchema,
  workshopApiTransportErrors,
} from '../../_lib/http';

export const WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION = 1 as const;
const WORKSHOP_AUTHORING_DASHBOARD_HTTP_SCHEMA_VERSION = 1 as const;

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

export const workshopSavedAuthoringDraftHttpResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  savedAuthoringDraftSchemaV1,
);

export const workshopCreatedDraftEntryHttpResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  createdDraftEntrySchemaV1,
);

export const workshopDeletedUnpublishedPackageHttpResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  deletedUnpublishedPackageSchemaV1,
);

const workshopAuthoringDashboardHttpResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_AUTHORING_DASHBOARD_HTTP_SCHEMA_VERSION,
  workshopAuthoringDashboardSchemaV1,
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
  status: number,
): Response {
  const { message } = workshopApiErrorMapping(code, authoringErrors, transportErrors);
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
  status: number,
): WorkshopHttpFailureOutcome {
  return Object.freeze({
    response: workshopAuthoringHttpError(code, status),
    code,
    status,
  });
}

const checkLabelSchema = z.string().min(1).max(64).regex(/^[A-Za-z0-9_]+$/u);
const authoringCheckSchema = z.object({
  reason: checkLabelSchema,
  expected: z.record(checkLabelSchema, z.unknown()),
  observed: z.record(checkLabelSchema, z.unknown()),
});
const checkCounterSchema = z.number().int().nonnegative().safe();
const MAX_CHECK_DEPTH = 4;
const MAX_CHECK_COUNTERS = 16;

/** An own data property only: accessors on caught errors are never invoked. */
function ownDataProperty(value: object, key: 'cause' | 'check'): unknown {
  const descriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(value, key);
  return descriptor !== undefined && 'value' in descriptor ? descriptor.value : undefined;
}

/**
 * The fixed reason and integer operands of a rejected Draft comparison, from the
 * error or its causes. Hash operands stay on the error for the exception record.
 * A malformed error yields no projection rather than breaking the error boundary.
 */
function projectAuthoringCheck(error: unknown): SanitizedWorkshopError | undefined {
  try {
    let current = error;
    for (let depth = 0; depth < MAX_CHECK_DEPTH && current instanceof Error; depth += 1) {
      const parsed = authoringCheckSchema.safeParse(ownDataProperty(current, 'check'));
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
      current = ownDataProperty(current, 'cause');
    }
  } catch {
    // Hostile proxies or accessors inside a check must not replace the failure response.
  }
  return undefined;
}

export function projectWorkshopAuthoringHttpError(
  error: unknown,
): WorkshopHttpFailureOutcome {
  const { code, status } = classifyWorkshopAuthoringError(error);
  const errorProjection = projectAuthoringCheck(error);
  const outcome = workshopAuthoringHttpFailure(code, status);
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
  codec: Readonly<{
    currentSchema: z.ZodType<Readonly<{ schemaVersion: number; data: Data }>>;
    encode: (data: Data) => Readonly<{ schemaVersion: number; data: Data }>;
  }>,
  data: Data,
): Response {
  return workshopBrowserJsonResponse(codec.currentSchema, codec.encode(data), {
    headers: WORKSHOP_API_NO_STORE_HEADERS,
  });
}

export function workshopAuthoringDashboardResponse(
  dashboard: WorkshopAuthoringDashboardV1,
): Response {
  return workshopBrowserJsonResponse(
    workshopAuthoringDashboardHttpResponseSchemaV1,
    {
      schemaVersion: WORKSHOP_AUTHORING_DASHBOARD_HTTP_SCHEMA_VERSION,
      data: dashboard,
    },
    { headers: WORKSHOP_API_NO_STORE_HEADERS },
  );
}
