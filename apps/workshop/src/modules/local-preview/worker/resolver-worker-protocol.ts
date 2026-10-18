import { z } from 'zod';

import { localPreviewSolverInputSchemaV1 } from '@/modules/local-preview/domain';

export const WorkshopResolverWorkerProtocolSchemaVersion = 1 as const;

const requestIdSchema = z.number().int().positive().safe();

const resolverWorkerRequestSchemaV1 = z.strictObject({
  schemaVersion: z.literal(WorkshopResolverWorkerProtocolSchemaVersion),
  kind: z.literal('solve'),
  requestId: requestIdSchema,
  input: localPreviewSolverInputSchemaV1,
});

const resolverWorkerResponseSchemaV1 = z.discriminatedUnion('kind', [
  z.strictObject({
    schemaVersion: z.literal(WorkshopResolverWorkerProtocolSchemaVersion),
    kind: z.literal('result'),
    requestId: requestIdSchema,
    output: z.unknown(),
    memoryByteLength: z.number().int().nonnegative().safe().nullable(),
  }),
  z.strictObject({
    schemaVersion: z.literal(WorkshopResolverWorkerProtocolSchemaVersion),
    kind: z.literal('error'),
    requestId: requestIdSchema,
  }),
]);

export type WorkshopResolverWorkerRequestV1 = z.infer<
  typeof resolverWorkerRequestSchemaV1
>;
export type WorkshopResolverWorkerResponseV1 = z.infer<
  typeof resolverWorkerResponseSchemaV1
>;
type WorkshopResolverWorkerResponsePayloadV1 =
  WorkshopResolverWorkerResponseV1 extends infer Response
    ? Response extends WorkshopResolverWorkerResponseV1
      ? Omit<Response, 'schemaVersion'>
      : never
    : never;

export function encodeWorkshopResolverWorkerRequestV1(
  input: Omit<WorkshopResolverWorkerRequestV1, 'schemaVersion'>,
): WorkshopResolverWorkerRequestV1 {
  return resolverWorkerRequestSchemaV1.parse({
    schemaVersion: WorkshopResolverWorkerProtocolSchemaVersion,
    ...input,
  });
}

export function decodeWorkshopResolverWorkerRequestV1(
  input: unknown,
): WorkshopResolverWorkerRequestV1 {
  return resolverWorkerRequestSchemaV1.parse(input);
}

export function encodeWorkshopResolverWorkerResponseV1(
  input: WorkshopResolverWorkerResponsePayloadV1,
): WorkshopResolverWorkerResponseV1 {
  return resolverWorkerResponseSchemaV1.parse({
    schemaVersion: WorkshopResolverWorkerProtocolSchemaVersion,
    ...input,
  });
}

export function decodeWorkshopResolverWorkerResponseV1(
  input: unknown,
): WorkshopResolverWorkerResponseV1 {
  return resolverWorkerResponseSchemaV1.parse(input);
}
