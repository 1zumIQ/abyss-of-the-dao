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

export const WorkshopResolverWorkerProtocolSchemaVersion = 1 as const;

const requestIdSchema = z.number().int().positive().safe();
const solverFailureStageSchema = z.enum(localPreviewSolverFailureStages);

const resolverWorkerRequestDataSchemaV1 = z.strictObject({
  kind: z.literal('solve'),
  requestId: requestIdSchema,
  input: localPreviewSolverInputSchemaV1,
});

const resolverWorkerResponseDataSchemaV1 = z.discriminatedUnion('kind', [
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
    exception: z.instanceof(Error).optional(),
  }),
]);

const requestCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WorkshopResolverWorkerProtocolSchemaVersion,
  dataSchema: resolverWorkerRequestDataSchemaV1,
});

const responseCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WorkshopResolverWorkerProtocolSchemaVersion,
  dataSchema: resolverWorkerResponseDataSchemaV1,
});

export type WorkshopResolverWorkerRequestV1 = z.infer<
  typeof resolverWorkerRequestDataSchemaV1
>;
export type WorkshopResolverWorkerResponseV1 = z.infer<
  typeof resolverWorkerResponseDataSchemaV1
>;

export function encodeWorkshopResolverWorkerRequestV1(
  input: WorkshopResolverWorkerRequestV1,
) {
  return requestCodec.encode(input);
}

export function decodeWorkshopResolverWorkerRequestV1(
  input: unknown,
): WorkshopResolverWorkerRequestV1 {
  return requestCodec.decode(input).data;
}

export function encodeWorkshopResolverWorkerResponseV1(
  input: WorkshopResolverWorkerResponseV1,
) {
  return responseCodec.encode(input);
}

export function decodeWorkshopResolverWorkerResponseV1(
  input: unknown,
): WorkshopResolverWorkerResponseV1 {
  return responseCodec.decode(input).data;
}
