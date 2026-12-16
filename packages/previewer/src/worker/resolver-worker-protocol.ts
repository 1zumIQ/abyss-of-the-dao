import { z } from 'zod';

import {
  localPreviewSolverFailureStages,
} from '@daoyuan/previewer/domain/resolver/kernel';
import {
  localPreviewSolverInputSchemaV1,
} from '@daoyuan/previewer/domain/resolver/wire';

import { workshopWorkerExceptionSchema } from './worker-exception';

// The preview Worker creates its nested resolver Worker from the same build,
// so both ends always share these schemas and messages carry no Envelope.

const requestIdSchema = z.number().int().positive().safe();
const solverFailureStageSchema = z.enum(localPreviewSolverFailureStages);

const resolverWorkerRequestSchema = z.strictObject({
  kind: z.literal('solve'),
  requestId: requestIdSchema,
  input: localPreviewSolverInputSchemaV1,
});

const resolverWorkerResponseSchema = z.discriminatedUnion('kind', [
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
    exception: workshopWorkerExceptionSchema.optional(),
  }),
]);

type WorkshopResolverWorkerRequest = z.infer<typeof resolverWorkerRequestSchema>;
type WorkshopResolverWorkerResponse = z.infer<typeof resolverWorkerResponseSchema>;

export function encodeWorkshopResolverWorkerRequest(
  input: WorkshopResolverWorkerRequest,
): WorkshopResolverWorkerRequest {
  // The adapter has validated the complete graph. The nested Worker decodes its own copy.
  return { kind: 'solve', requestId: requestIdSchema.parse(input.requestId), input: input.input };
}

export function decodeWorkshopResolverWorkerRequest(
  input: unknown,
): WorkshopResolverWorkerRequest {
  return resolverWorkerRequestSchema.parse(input);
}

export function encodeWorkshopResolverWorkerResponse(
  input: WorkshopResolverWorkerResponse,
): WorkshopResolverWorkerResponse {
  return resolverWorkerResponseSchema.parse(input);
}

export function decodeWorkshopResolverWorkerResponse(
  input: unknown,
): WorkshopResolverWorkerResponse {
  return resolverWorkerResponseSchema.parse(input);
}

const addressedRequestSchema = z.object({ requestId: requestIdSchema });

/**
 * The request ID of a message that failed to decode, when it is readable, so
 * the resolver Worker can still answer the request its owner is awaiting.
 */
export function readWorkshopResolverWorkerRequestId(input: unknown): number | null {
  const addressed = addressedRequestSchema.safeParse(input);
  return addressed.success ? addressed.data.requestId : null;
}
