import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const EMBED_COOKIE_PROBE_SCHEMA_VERSION = 1 as const;

const embedCookieProbeChallengeSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/u);
const embedCookieProbeRequestDataSchema = z.discriminatedUnion('operation', [
  z.strictObject({ operation: z.literal('issue') }),
  z.strictObject({
    operation: z.literal('confirm'),
    challenge: embedCookieProbeChallengeSchema,
  }),
]);
const embedCookieProbeResponseDataSchema = z.discriminatedUnion('operation', [
  z.strictObject({
    operation: z.literal('issued'),
    challenge: embedCookieProbeChallengeSchema,
  }),
  z.strictObject({
    operation: z.literal('confirmed'),
    cookieRoundTrip: z.enum(['available', 'unavailable']),
  }),
]);

export const embedCookieProbeRequestCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: EMBED_COOKIE_PROBE_SCHEMA_VERSION,
  dataSchema: embedCookieProbeRequestDataSchema,
});

export const embedCookieProbeResponseCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: EMBED_COOKIE_PROBE_SCHEMA_VERSION,
  dataSchema: embedCookieProbeResponseDataSchema,
});

export type EmbedCookieProbeRequest = z.infer<typeof embedCookieProbeRequestDataSchema>;
export type EmbedCookieProbeResponse = z.infer<typeof embedCookieProbeResponseDataSchema>;

export function encodeEmbedCookieProbeRequest(value: EmbedCookieProbeRequest) {
  return embedCookieProbeRequestCodec.encode(value);
}

export function decodeEmbedCookieProbeRequest(
  value: unknown,
): EmbedCookieProbeRequest | null {
  const decoded = embedCookieProbeRequestCodec.safeDecode(value);
  return decoded.success ? decoded.data.data : null;
}

export function encodeEmbedCookieProbeResponse(value: EmbedCookieProbeResponse) {
  return embedCookieProbeResponseCodec.encode(value);
}

export function decodeEmbedCookieProbeResponse(
  value: unknown,
): EmbedCookieProbeResponse | null {
  const decoded = embedCookieProbeResponseCodec.safeDecode(value);
  return decoded.success ? decoded.data.data : null;
}

