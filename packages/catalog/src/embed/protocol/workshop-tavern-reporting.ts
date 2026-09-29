import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const WORKSHOP_TAVERN_REPORTING_MESSAGE_SOURCE =
  'daoyuan-workshop-tavern-reporting' as const;

const connectionTokenSchema = z.string()
  .min(8)
  .max(128)
  .regex(/^[a-zA-Z0-9_-]+$/u);

const reportingMessageSchemaV1 = z.object({
  source: z.literal(WORKSHOP_TAVERN_REPORTING_MESSAGE_SOURCE),
  type: z.literal('consent'),
  connectionActionId: connectionTokenSchema,
  channelId: connectionTokenSchema,
  sessionNonce: connectionTokenSchema,
  enabled: z.boolean(),
});

/** Separate from the independently released Tavern business MessagePort protocol. */
export const workshopTavernReportingMessageCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: reportingMessageSchemaV1,
});

export type WorkshopTavernReportingMessageV1 = z.infer<typeof reportingMessageSchemaV1>;
