import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
  type SchemaEnvelope,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const DPOP_CONSUMER_SCHEMA_VERSION = 1 as const;
export const WIKI_APPLAUSE_CONSUMER_POLICY_ID = 'wiki.applause.v1' as const;

export const consumerPolicyIdSchema = z.literal(WIKI_APPLAUSE_CONSUMER_POLICY_ID);
export const dpopAttemptIdSchema = z.string().regex(/^[A-Za-z0-9_-]{32,64}$/u);
export const dpopJwkThumbprintSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/u);
export const dpopPollSecretSchema = z.string().regex(/^[A-Za-z0-9_-]{43,86}$/u);

const canonicalIsoTimestampSchema = z.string().refine((value) => {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === value;
}, { message: 'Expected a canonical ISO timestamp' });

/**
 * Unknown extension members are stripped so every boundary normalizes back to
 * the same three binding facts. HTTP request parsers separately reject
 * policy-like override fields such as audience, scope and TTL.
 */
const boundDpopAttemptDataSchema = z.object({
  attemptId: dpopAttemptIdSchema,
  consumerPolicyId: consumerPolicyIdSchema,
  jkt: dpopJwkThumbprintSchema,
});
const boundDpopAttemptEnvelopeSchema = createEnvelopeSchema(
  DPOP_CONSUMER_SCHEMA_VERSION,
  boundDpopAttemptDataSchema,
);

export const boundDpopAttemptCodec = createVersionedEnvelopeCodec({
  schemaVersion: DPOP_CONSUMER_SCHEMA_VERSION,
  dataSchema: boundDpopAttemptDataSchema,
  persistedSchema: boundDpopAttemptEnvelopeSchema,
  migrate: (persisted) => persisted.data,
});

const dpopAttemptCreateResponseDataSchema = z.strictObject({
  attempt: boundDpopAttemptEnvelopeSchema,
  pollSecret: dpopPollSecretSchema,
  expiresAt: canonicalIsoTimestampSchema,
  startUrl: z.string().url().max(4_096),
});
const dpopAttemptResultRequestDataSchema = z.strictObject({
  attempt: boundDpopAttemptEnvelopeSchema,
  pollSecret: dpopPollSecretSchema,
});
const dpopAttemptResultResponseDataSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('pending') }),
  z.strictObject({ status: z.literal('cancelled') }),
  z.strictObject({ status: z.literal('failed') }),
  z.strictObject({
    status: z.literal('succeeded'),
    attempt: boundDpopAttemptEnvelopeSchema,
    accessToken: z.string().min(16).max(4_096),
    expiresAt: canonicalIsoTimestampSchema,
  }),
]);

function currentCodec<CurrentData>(dataSchema: z.ZodType<CurrentData>) {
  const persistedSchema = createEnvelopeSchema(DPOP_CONSUMER_SCHEMA_VERSION, dataSchema);
  return createVersionedEnvelopeCodec({
    schemaVersion: DPOP_CONSUMER_SCHEMA_VERSION,
    dataSchema,
    persistedSchema,
    migrate: (persisted) => persisted.data,
  });
}

export const dpopAttemptCreateResponseCodec = currentCodec(
  dpopAttemptCreateResponseDataSchema,
);
export const dpopAttemptResultRequestCodec = currentCodec(
  dpopAttemptResultRequestDataSchema,
);
export const dpopAttemptResultResponseCodec = currentCodec(
  dpopAttemptResultResponseDataSchema,
);

export type ConsumerPolicyId = z.infer<typeof consumerPolicyIdSchema>;
export type BoundDpopAttempt = z.infer<typeof boundDpopAttemptDataSchema>;
export type BoundDpopAttemptEnvelope = SchemaEnvelope<
  typeof DPOP_CONSUMER_SCHEMA_VERSION,
  BoundDpopAttempt
>;
export type DpopAttemptCreateResponse = z.infer<
  typeof dpopAttemptCreateResponseDataSchema
>;
export type DpopAttemptResultRequest = z.infer<
  typeof dpopAttemptResultRequestDataSchema
>;
export type DpopAttemptResultResponse = z.infer<
  typeof dpopAttemptResultResponseDataSchema
>;

function decodedData<T>(
  decoded: { success: true; data: { data: T } } | { success: false },
): T | null {
  return decoded.success ? decoded.data.data : null;
}

export function encodeBoundDpopAttempt(value: BoundDpopAttempt): BoundDpopAttemptEnvelope {
  return boundDpopAttemptCodec.encode(value);
}

export function decodeBoundDpopAttempt(value: unknown): BoundDpopAttempt | null {
  return decodedData(boundDpopAttemptCodec.safeDecode(value));
}

export function encodeDpopAttemptCreateResponse(value: DpopAttemptCreateResponse) {
  return dpopAttemptCreateResponseCodec.encode(value);
}

export function decodeDpopAttemptCreateResponse(
  value: unknown,
): DpopAttemptCreateResponse | null {
  return decodedData(dpopAttemptCreateResponseCodec.safeDecode(value));
}

export function encodeDpopAttemptResultRequest(value: DpopAttemptResultRequest) {
  return dpopAttemptResultRequestCodec.encode(value);
}

export function decodeDpopAttemptResultRequest(
  value: unknown,
): DpopAttemptResultRequest | null {
  return decodedData(dpopAttemptResultRequestCodec.safeDecode(value));
}

export function encodeDpopAttemptResultResponse(value: DpopAttemptResultResponse) {
  return dpopAttemptResultResponseCodec.encode(value);
}

export function decodeDpopAttemptResultResponse(
  value: unknown,
): DpopAttemptResultResponse | null {
  return decodedData(dpopAttemptResultResponseCodec.safeDecode(value));
}

const CONSUMER_REQUEST_BASE = 'https://daoyuan.invalid';

export function isWikiApplauseConsumerRequest(method: string, path: string): boolean {
  let url: URL;
  try {
    url = new URL(path, CONSUMER_REQUEST_BASE);
  } catch {
    return false;
  }
  if (
    url.origin !== CONSUMER_REQUEST_BASE
    || url.hash
    || `${url.pathname}${url.search}` !== path
  ) return false;
  const normalizedMethod = method.toUpperCase();
  if (url.pathname === '/api/v1/characters/applause') {
    return normalizedMethod === 'POST' && url.search === '';
  }
  if (url.pathname === '/api/v1/characters/applause/quota') {
    return normalizedMethod === 'GET' || normalizedMethod === 'HEAD';
  }
  return false;
}
