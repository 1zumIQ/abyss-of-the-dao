import * as z from 'zod';

import { localPreviewSolverFailureStages } from '@daoyuan/previewer/domain/resolver/kernel';
import type { LocalPreviewSolverInputV1 } from '@daoyuan/previewer/domain/resolver/wire';

import { workshopWorkerExceptionSchema } from './worker-exception';

// The preview Worker creates its nested resolver Worker from the same build,
// so both ends always share these schemas and messages carry no Envelope.

const requestIdSchema = z.number().int().positive().safe();
const solverFailureStageSchema = z.enum(localPreviewSolverFailureStages);

const resolverWorkerRequestSchema = z.strictObject({
  kind: z.literal('solve'),
  requestId: requestIdSchema,
  // The WASM solver validates the graph. Its schema here would repeat that and bring the domain into this Worker.
  input: z.custom<LocalPreviewSolverInputV1>((value) => typeof value === 'object' && value !== null),
});

const resolverWorkerResponseSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('result'),
    requestId: requestIdSchema,
    output: z.unknown(),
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
  return resolverWorkerRequestSchema.parse(input);
}

export const decodeWorkshopResolverWorkerRequest = resolverWorkerRequestSchema.parse;

export function encodeWorkshopResolverWorkerResponse(
  input: WorkshopResolverWorkerResponse,
): WorkshopResolverWorkerResponse {
  return resolverWorkerResponseSchema.parse(input);
}

export const decodeWorkshopResolverWorkerResponse = resolverWorkerResponseSchema.parse;

const addressedRequestSchema = z.object({ requestId: requestIdSchema });

/**
 * The request ID of a message that failed to decode, when it is readable, so
 * the resolver Worker can still answer the request its owner is awaiting.
 */
export function readWorkshopResolverWorkerRequestId(input: unknown): number | null {
  const addressed = addressedRequestSchema.safeParse(input);
  return addressed.success ? addressed.data.requestId : null;
}
