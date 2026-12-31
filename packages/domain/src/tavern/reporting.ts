import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import { workshopTavernProtocolTokenSchema } from './discovery';

export const WORKSHOP_TAVERN_REPORTING_MESSAGE_SOURCE =
  'daoyuan-workshop-tavern-reporting' as const;

const reportingMessageSchemaV1 = z.object({
  source: z.literal(WORKSHOP_TAVERN_REPORTING_MESSAGE_SOURCE),
  type: z.literal('consent'),
  connectionActionId: workshopTavernProtocolTokenSchema,
  channelId: workshopTavernProtocolTokenSchema,
  sessionNonce: workshopTavernProtocolTokenSchema,
  enabled: z.boolean(),
});

/** Separate from the independently released Tavern business MessagePort protocol. */
export const workshopTavernReportingMessageCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: reportingMessageSchemaV1,
});

