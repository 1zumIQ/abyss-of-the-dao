import {
  createCurrentVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  localPreviewSolverFailureStages,
} from '@/modules/local-preview/domain/resolver/kernel';
import {
  localPreviewSolverInputSchemaV1,
} from '@/modules/local-preview/domain/resolver/wire';

import { workshopWorkerExceptionSchemaV1 } from './worker-exception';

/** v2 carries a solver failure's exception as bounded text instead of a cloned Error. */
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
    exception: workshopWorkerExceptionSchemaV1.optional(),
  }),
]);

const requestCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WorkshopResolverWorkerProtocolSchemaVersion,
  dataSchema: resolverWorkerRequestDataSchemaV2,
});

const responseCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WorkshopResolverWorkerProtocolSchemaVersion,
  dataSchema: resolverWorkerResponseDataSchemaV2,
});

type WorkshopResolverWorkerRequestV2 = z.infer<
  typeof resolverWorkerRequestDataSchemaV2
>;
type WorkshopResolverWorkerResponseV2 = z.infer<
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

const addressedRequestSchema = z.object({
  data: z.object({ requestId: requestIdSchema }),
});

/**
 * The request ID of a message that failed to decode, when it is readable, so
 * the resolver Worker can still answer the request its owner is awaiting.
 */
export function readWorkshopResolverWorkerRequestId(input: unknown): number | null {
  const addressed = addressedRequestSchema.safeParse(input);
  return addressed.success ? addressed.data.data.requestId : null;
}
