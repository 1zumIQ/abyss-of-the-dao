import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  localPreviewSolverFailureStages,
} from '@/modules/local-preview/domain/resolver/kernel';
import {
  localPreviewSolverInputSchemaV1,
} from '@/modules/local-preview/domain/resolver/wire';

export const WorkshopResolverWorkerProtocolSchemaVersion = 2 as const;

const requestIdSchema = z.number().int().positive().safe();
const solverFailureStageSchema = z.enum(localPreviewSolverFailureStages);

const resolverWorkerRequestDataSchemaV2 = z.strictObject({
  kind: z.literal('solve'),
  requestId: requestIdSchema,
  input: localPreviewSolverInputSchemaV1,
});

const resolverWorkerResponseDataSchemaV2 = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('result'),
    requestId: requestIdSchema,
    output: z.unknown(),
    memoryByteLength: z.number().int().nonnegative().safe().nullable(),
  }),
  z.strictObject({
    kind: z.literal('error'),
    requestId: requestIdSchema,
    stage: solverFailureStageSchema,
  }),
]);

const requestCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopResolverWorkerProtocolSchemaVersion,
  dataSchema: resolverWorkerRequestDataSchemaV2,
  persistedSchema: createEnvelopeSchema(
    WorkshopResolverWorkerProtocolSchemaVersion,
    resolverWorkerRequestDataSchemaV2,
  ),
  migrate: ({ data }) => data,
});

const responseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopResolverWorkerProtocolSchemaVersion,
  dataSchema: resolverWorkerResponseDataSchemaV2,
  persistedSchema: createEnvelopeSchema(
    WorkshopResolverWorkerProtocolSchemaVersion,
    resolverWorkerResponseDataSchemaV2,
  ),
  migrate: ({ data }) => data,
});

export type WorkshopResolverWorkerRequestV2 = z.infer<
  typeof resolverWorkerRequestDataSchemaV2
>;
export type WorkshopResolverWorkerResponseV2 = z.infer<
  typeof resolverWorkerResponseDataSchemaV2
>;

export function encodeWorkshopResolverWorkerRequestV2(
  input: WorkshopResolverWorkerRequestV2,
) {
  return requestCodec.encode(input);
}

export function decodeWorkshopResolverWorkerRequestV2(
  input: unknown,
): WorkshopResolverWorkerRequestV2 {
  return requestCodec.decode(input).data;
}

export function encodeWorkshopResolverWorkerResponseV2(
  input: WorkshopResolverWorkerResponseV2,
) {
  return responseCodec.encode(input);
}

export function decodeWorkshopResolverWorkerResponseV2(
  input: unknown,
): WorkshopResolverWorkerResponseV2 {
  return responseCodec.decode(input).data;
}
