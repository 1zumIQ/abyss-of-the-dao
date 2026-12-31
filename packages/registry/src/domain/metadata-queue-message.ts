import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

const RegistryMetadataQueueMessageSchemaVersion = 1 as const;

const registryMetadataQueueMessageDataSchemaV1 = z.discriminatedUnion(
  'kind',
  [
    z.strictObject({
      kind: z.literal('request_committed'),
      requestId: z.uuidv7(),
    }),
    z.strictObject({ kind: z.literal('card_manifest_reconciliation') }),
    z.strictObject({ kind: z.literal('scheduled_reconciliation') }),
    z.strictObject({ kind: z.literal('redrive'), afterRequestId: z.uuidv7() }),
  ],
);

export const registryMetadataQueueMessageSchemaV1 = createEnvelopeSchema(
  RegistryMetadataQueueMessageSchemaVersion,
  registryMetadataQueueMessageDataSchemaV1,
);

export const registryMetadataQueueMessageCodec = createVersionedEnvelopeCodec({
  schemaVersion: RegistryMetadataQueueMessageSchemaVersion,
  dataSchema: registryMetadataQueueMessageDataSchemaV1,
  persistedSchema: registryMetadataQueueMessageSchemaV1,
});

export type RegistryMetadataQueueMessageDataV1 = z.infer<
  typeof registryMetadataQueueMessageDataSchemaV1
>;
export type RegistryMetadataQueueMessageV1 = z.infer<
  typeof registryMetadataQueueMessageSchemaV1
>;
