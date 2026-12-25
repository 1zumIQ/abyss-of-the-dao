import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import { isWorkshopPath } from './discord-navigation';
import {
  EXTERNAL_AUTH_FRAME_SOURCE,
  EXTERNAL_AUTH_HOST_SOURCE,
  externalAuthBridgeIdSchema,
  externalAuthEmbedReturnToSchema,
} from './external-embed-auth';

const workshopReturnToSchema = externalAuthEmbedReturnToSchema.refine((value) => {
  const base = 'https://daoyuan.invalid';
  try {
    const url = new URL(value, base);
    const decoded = new URL(decodeURIComponent(url.pathname), base);
    return decoded.origin === base
      && isWorkshopPath(decoded.pathname)
      && decoded.pathname !== '/workshop/api'
      && !decoded.pathname.startsWith('/workshop/api/');
  } catch {
    return false;
  }
});

// An independent, additive capability: old Auth v2 hosts/frames keep their
// unchanged OAuth messages and ignore this recovery-only protocol.
const dataSchema = z.discriminatedUnion('type', [
  z.object({
    source: z.literal(EXTERNAL_AUTH_HOST_SOURCE),
    type: z.literal('workshop-recovery-capability'),
    bridgeId: externalAuthBridgeIdSchema,
  }),
  z.object({
    source: z.literal(EXTERNAL_AUTH_FRAME_SOURCE),
    type: z.literal('open-workshop'),
    bridgeId: externalAuthBridgeIdSchema,
    returnTo: workshopReturnToSchema,
  }),
]);

export const workshopAuthRecoveryCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 1,
  dataSchema,
});
