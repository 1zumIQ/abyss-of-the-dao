import 'server-only';

import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { WORKSHOP_API_NO_STORE_HEADERS } from '@/app/workshop/api/_lib/http';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';

export const WORKSHOP_CONFIGURATION_WRITE_RETIREMENT_SCHEMA_VERSION = 1 as const;
export const WORKSHOP_CONFIGURATION_READ_RETIREMENT_SCHEMA_VERSION = 1 as const;

const workshopConfigurationUnavailableDataSchemaV1 = z.object({
  code: z.literal('NOT_FOUND'),
  message: z.literal(
    'The requested Workshop configuration endpoint does not exist',
  ),
  issues: z.array(z.never()).max(0),
});

const workshopConfigurationUnavailableResponseSchemaV1 = createEnvelopeSchema(
  1,
  workshopConfigurationUnavailableDataSchemaV1,
);

export const workshopConfigurationWriteRetirementDataSchemaV1 = z.object({
  code: z.literal('CONFIGURATION_WRITES_RETIRED'),
  message: z.literal(
    'Server-side Workshop configurations no longer accept changes',
  ),
});

export const workshopConfigurationWriteRetirementResponseSchemaV1 =
  createEnvelopeSchema(
    WORKSHOP_CONFIGURATION_WRITE_RETIREMENT_SCHEMA_VERSION,
    workshopConfigurationWriteRetirementDataSchemaV1,
  );

export const workshopConfigurationWriteRetirementResponseCodec =
  createVersionedEnvelopeCodec({
    schemaVersion: WORKSHOP_CONFIGURATION_WRITE_RETIREMENT_SCHEMA_VERSION,
    dataSchema: workshopConfigurationWriteRetirementDataSchemaV1,
    persistedSchema: workshopConfigurationWriteRetirementResponseSchemaV1,
    migrate: (persisted) => persisted.data,
  });

export const workshopConfigurationReadRetirementDataSchemaV1 = z.object({
  code: z.literal('CONFIGURATION_READS_RETIRED'),
  message: z.literal(
    'Server-side Workshop configurations are no longer available',
  ),
});

export const workshopConfigurationReadRetirementResponseSchemaV1 =
  createEnvelopeSchema(
    WORKSHOP_CONFIGURATION_READ_RETIREMENT_SCHEMA_VERSION,
    workshopConfigurationReadRetirementDataSchemaV1,
  );

export const workshopConfigurationReadRetirementResponseCodec =
  createVersionedEnvelopeCodec({
    schemaVersion: WORKSHOP_CONFIGURATION_READ_RETIREMENT_SCHEMA_VERSION,
    dataSchema: workshopConfigurationReadRetirementDataSchemaV1,
    persistedSchema: workshopConfigurationReadRetirementResponseSchemaV1,
    migrate: (persisted) => persisted.data,
  });

const writeRetirementData = Object.freeze({
  code: 'CONFIGURATION_WRITES_RETIRED' as const,
  message: 'Server-side Workshop configurations no longer accept changes' as const,
});

const readRetirementData = Object.freeze({
  code: 'CONFIGURATION_READS_RETIRED' as const,
  message: 'Server-side Workshop configurations are no longer available' as const,
});

const unavailableData = Object.freeze({
  code: 'NOT_FOUND' as const,
  message: 'The requested Workshop configuration endpoint does not exist' as const,
  issues: [] as const,
});

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

function unavailableResponse(): Response {
  return workshopBrowserJsonResponse(
    workshopConfigurationUnavailableResponseSchemaV1,
    {
      schemaVersion: 1,
      data: unavailableData,
    },
    {
      status: 404,
      headers: WORKSHOP_API_NO_STORE_HEADERS,
    },
  );
}

function headResponse(response: Response): Response {
  return new Response(null, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

/**
 * Terminal response for the retired server-configuration write surface. It is
 * deliberately independent of request parsing, identity, persistence, and the
 * legacy configuration runtime.
 */
export function workshopConfigurationWriteRetired(
  environment: WorkshopEnvironment = process.env,
): Response {
  if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
    return unavailableResponse();
  }
  return workshopBrowserJsonResponse(
    workshopConfigurationWriteRetirementResponseSchemaV1,
    workshopConfigurationWriteRetirementResponseCodec.encode(writeRetirementData),
    {
      status: 410,
      headers: WORKSHOP_API_NO_STORE_HEADERS,
    },
  );
}

/**
 * Terminal response for the retired server-configuration read surface. The
 * read and write lineages stay independent so either contract can evolve
 * without reinterpreting historical clients.
 */
export function workshopConfigurationReadRetired(
  environment: WorkshopEnvironment = process.env,
): Response {
  if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
    return unavailableResponse();
  }
  return workshopBrowserJsonResponse(
    workshopConfigurationReadRetirementResponseSchemaV1,
    workshopConfigurationReadRetirementResponseCodec.encode(readRetirementData),
    {
      status: 410,
      headers: WORKSHOP_API_NO_STORE_HEADERS,
    },
  );
}

/** HEAD mirrors the read response metadata without exposing a response body. */
export function workshopConfigurationReadRetiredHead(
  environment: WorkshopEnvironment = process.env,
): Response {
  return headResponse(workshopConfigurationReadRetired(environment));
}
