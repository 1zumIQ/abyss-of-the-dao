import * as z from 'zod';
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

/**
 * Optional failure evidence added after v1 shipped. Older peers omit it and
 * ignore it; an unrecognized value is dropped instead of rejecting the reply.
 * `failureId` is the server's, or the one this page reported a failure under
 * that no response explained.
 */
export const openingDirectoryErrorReasonSchema = z.enum([
  'http-status', 'transport', 'timeout', 'response-body', 'access-gate',
]);
export const OPENING_DIRECTORY_MAX_RETRY_AFTER_SECONDS = 86_400;
const errorEvidence = {
  reason: openingDirectoryErrorReasonSchema.optional().catch(undefined),
  httpStatus: z.number().int().min(100).max(599).optional().catch(undefined),
  failureId: z.uuid().optional().catch(undefined),
  retryAfterSeconds: z.number().int().nonnegative().max(OPENING_DIRECTORY_MAX_RETRY_AFTER_SECONDS).optional().catch(undefined),
};
const errorEvidenceSchema = z.object(errorEvidence);
export type OpeningDirectoryErrorEvidence = Readonly<z.output<typeof errorEvidenceSchema>>;

const bridgeDataSchema = z.discriminatedUnion('type', [
    z.object({ type: z.literal('ready') }),
    correlation.extend({ type: z.literal('load') }),
    correlation.extend({ type: z.literal('result'), directoryBytes }),
    correlation.extend({ type: z.literal('error'), code: openingDirectoryErrorCodeSchema, ...errorEvidence }),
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
