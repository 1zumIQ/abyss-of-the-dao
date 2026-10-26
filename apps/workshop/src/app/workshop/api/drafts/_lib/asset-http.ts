import 'server-only';

import {
  classifyWorkshopAuthoringError,
  workshopAuthoringErrorPresentation,
} from '@/app/workshop/api/authoring/_lib/error-presentation';

import {
  deletedDraftAssetSchemaV1,
  renamedDraftAssetSchemaV1,
} from '@daoyuan/editor/domain/asset-mutations';
import {
  workshopAuthoringErrorCodeSchema,
} from '@daoyuan/editor/domain/contracts';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  workshopApiErrorMapping,
  workshopApiTransportErrorCodeSchema,
  workshopApiTransportErrors,
} from '@/app/workshop/api/_lib/http';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import type { WorkshopHttpFailureOutcome } from '@daoyuan/workshop-observability/failure';

export const WORKSHOP_DRAFT_ASSET_HTTP_SCHEMA_VERSION = 1 as const;

const workshopDraftAssetHttpErrorCodeSchema = z.union([
  workshopApiTransportErrorCodeSchema,
  workshopAuthoringErrorCodeSchema,
]);

export const workshopRenamedDraftAssetHttpResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_DRAFT_ASSET_HTTP_SCHEMA_VERSION,
  renamedDraftAssetSchemaV1,
);

export const workshopDeletedDraftAssetHttpResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_DRAFT_ASSET_HTTP_SCHEMA_VERSION,
  deletedDraftAssetSchemaV1,
);

const workshopDraftAssetHttpErrorSchemaV1 = createEnvelopeSchema(
  WORKSHOP_DRAFT_ASSET_HTTP_SCHEMA_VERSION,
  z.object({
    code: workshopDraftAssetHttpErrorCodeSchema,
    message: z.string().min(1).max(256),
  }),
);

type WorkshopDraftAssetHttpErrorCode = z.infer<
  typeof workshopDraftAssetHttpErrorCodeSchema
>;

const transportErrors = workshopApiTransportErrors('draft asset');

export function workshopDraftAssetError(
  code: WorkshopDraftAssetHttpErrorCode,
  status: number,
): Response {
  const { message } = workshopApiErrorMapping(
    code,
    workshopAuthoringErrorPresentation,
    transportErrors,
  );
  return workshopBrowserJsonResponse(workshopDraftAssetHttpErrorSchemaV1, {
    schemaVersion: WORKSHOP_DRAFT_ASSET_HTTP_SCHEMA_VERSION,
    data: { code, message },
  }, {
    status,
    headers: WORKSHOP_API_NO_STORE_HEADERS,
  });
}

export function projectWorkshopDraftAssetError(
  error: unknown,
): WorkshopHttpFailureOutcome {
  const { code, status } = classifyWorkshopAuthoringError(error);
  return Object.freeze({
    response: workshopDraftAssetError(code, status),
    code,
    status,
  });
}
