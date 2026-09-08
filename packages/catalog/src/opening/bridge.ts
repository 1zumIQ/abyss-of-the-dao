import { z } from 'zod';
import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';

import { OPENING_DIRECTORY_MAX_BYTES } from './directory';

export const openingDirectoryErrorCodeSchema = z.enum([
  'unauthenticated', 'forbidden', 'unavailable', 'incompatible', 'invalid-directory',
]);
export type OpeningDirectoryErrorCode = z.infer<typeof openingDirectoryErrorCodeSchema>;
export const openingDirectoryHttpErrorCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({ code: openingDirectoryErrorCodeSchema }),
});

const correlation = z.object({ nonce: z.uuid(), requestId: z.uuid() });
const directoryBytes = z.string().max(OPENING_DIRECTORY_MAX_BYTES).refine(
  (value) => new TextEncoder().encode(value).byteLength <= OPENING_DIRECTORY_MAX_BYTES,
  'Opening directory exceeds its byte budget',
);

const bridgeDataSchema = z.discriminatedUnion('type', [
    z.object({ type: z.literal('ready') }),
    correlation.extend({ type: z.literal('load') }),
    correlation.extend({ type: z.literal('result'), directoryBytes }),
    correlation.extend({ type: z.literal('error'), code: openingDirectoryErrorCodeSchema }),
  ]);
export const openingDirectoryBridgeCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1, dataSchema: bridgeDataSchema,
});
export const openingDirectoryBridgeMessageSchemaV1 = openingDirectoryBridgeCodec.persistedSchema;
export type OpeningDirectoryBridgeMessageV1 = z.infer<
  typeof openingDirectoryBridgeMessageSchemaV1
>;

export function encodeOpeningDirectoryBridgeMessage(
  data: OpeningDirectoryBridgeMessageV1['data'],
): OpeningDirectoryBridgeMessageV1 {
  return openingDirectoryBridgeCodec.encode(data);
}
