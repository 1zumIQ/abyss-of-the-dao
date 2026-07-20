import 'server-only';

import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { workshopBrowserJsonResponse } from '@/platform/browser-json';

import {
  WORKSHOP_CONFIGURATION_NO_STORE_HEADERS,
  workshopConfigurationHttpError,
} from './http';

export const WORKSHOP_CONFIGURATION_WRITE_RETIREMENT_SCHEMA_VERSION = 1 as const;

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

const retirementData = Object.freeze({
  code: 'CONFIGURATION_WRITES_RETIRED' as const,
  message: 'Server-side Workshop configurations no longer accept changes' as const,
});

/**
 * Terminal response for the retired server-configuration write surface. It is
 * deliberately independent of request parsing, identity, persistence, and the
 * legacy configuration runtime.
 */
export function workshopConfigurationWriteRetired(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Response {
  if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
    return workshopConfigurationHttpError('NOT_FOUND');
  }
  return workshopBrowserJsonResponse(
    workshopConfigurationWriteRetirementResponseSchemaV1,
    workshopConfigurationWriteRetirementResponseCodec.encode(retirementData),
    {
      status: 410,
      headers: WORKSHOP_CONFIGURATION_NO_STORE_HEADERS,
    },
  );
}
