import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

/**
 * Portless frame discovery. It precedes, and stays independent of, the
 * shipped business-message lineages. Hosts without a reader ignore it.
 */
export const WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE =
  'daoyuan-workshop-tavern-frame' as const;

const documentIdSchema = z.string()
  .min(8)
  .max(128)
  .regex(/^[a-zA-Z0-9_-]+$/u);

/**
 * Sent once after the page listens for offers. Older hosts ignore it and keep
 * sending unsolicited ready offers. `documentId` names the requesting
 * document: a same-origin replacement keeps the frame window and origin, so
 * only this identity separates its request from a repeat of the replaced
 * document's. Shipped pages omit it and keep their first request's offer.
 */
export const workshopTavernConnectionRequestCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({
    source: z.literal(WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE),
    type: z.literal('request-connection'),
    documentId: documentIdSchema.optional(),
  }),
});
