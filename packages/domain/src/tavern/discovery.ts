import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

/**
 * Portless frame startup signals. They precede, and stay independent of, the
 * shipped business-message lineages, so a page can send them before its
 * business bridge has loaded. Hosts without a reader ignore them.
 */
export const WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE =
  'daoyuan-workshop-tavern-frame' as const;

/**
 * An unguessable ID one page issues and another echoes: every connection
 * action, channel, nonce, startup document and maintenance handle of the
 * Tavern protocols. It lives here because startup loads nothing else.
 */
export const workshopTavernProtocolTokenSchema = z.string()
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
    documentId: workshopTavernProtocolTokenSchema.optional(),
  }),
});

const WORKSHOP_TAVERN_STARTUP_FAILURE_REASONS = [
  // The bridge module could not load or evaluate.
  'bridge-unavailable',
  // The bridge loaded, but starting its connection threw.
  'bridge-activation-failed',
] as const;

export type WorkshopTavernStartupFailureReason =
  (typeof WORKSHOP_TAVERN_STARTUP_FAILURE_REASONS)[number];

/**
 * A page whose Tavern bridge cannot start says so once, with a bounded
 * reason, instead of leaving the host to its generic startup deadline. Hosts
 * without this reader ignore it and keep that deadline.
 */
export const workshopTavernStartupFailureCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({
    source: z.literal(WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE),
    type: z.literal('startup-failed'),
    reason: z.enum(WORKSHOP_TAVERN_STARTUP_FAILURE_REASONS),
  }),
});
