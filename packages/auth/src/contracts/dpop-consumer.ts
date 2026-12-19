import {
  createSingleVersionEnvelopeCodec,
  type SchemaEnvelope,
} from '@daoyuan/schema/versioned-envelope';
import { canonicalIsoTimestampSchema } from '@daoyuan/schema/text';
import { z } from 'zod';
import { daoyuanWikiLegalVersionSchema } from './legal';

export const DPOP_CONSUMER_SCHEMA_VERSION = 2 as const;
export const DPOP_GRANT_SCHEMA_VERSION = 2 as const;
export const DPOP_GRANT_TYPE = 'daoyuan-dpop-grant+jwt' as const;
export const DPOP_GRANT_AUDIENCE = 'urn:daoyuan:auth:dpop-grant:v2' as const;
export const DPOP_GRANT_TTL_SECONDS = 30 * 24 * 60 * 60;
export const DPOP_ACCESS_TOKEN_TTL_SECONDS = 5 * 60;
export const WIKI_APPLAUSE_CONSUMER_POLICY_ID = 'wiki.applause.v1' as const;
export const WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID =
  'workshop.artifact-download.v1' as const;

export const consumerPolicyIdSchema = z.enum([
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
]);
export const dpopAttemptIdSchema = z.string().regex(/^[A-Za-z0-9_-]{32,64}$/u);
export const dpopJwkThumbprintSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/u);
/** Structural claims only. The verifier also binds the signature, issuer, key, policy and time. */
export const dpopGrantHeaderSchema = z.strictObject({
  alg: z.literal('HS256'),
  typ: z.literal(DPOP_GRANT_TYPE),
});
const sortedConsumerPolicyIdsSchema = z.array(consumerPolicyIdSchema)
  .min(1)
  .max(16)
  .superRefine((value, context) => {
    const sorted = [...new Set(value)].sort();
    if (
      sorted.length !== value.length
      || sorted.some((policyId, index) => value[index] !== policyId)
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Consumer policy IDs must be sorted and unique',
      });
    }
  });

export const dpopGrantClaimsSchema = z.strictObject({
  schemaVersion: z.literal(DPOP_GRANT_SCHEMA_VERSION),
  iss: z.string(),
  aud: z.literal(DPOP_GRANT_AUDIENCE),
  sub: z.string().regex(/^[a-f0-9]{64}$/u),
  iat: z.number().int().nonnegative(),
  exp: z.number().int().positive(),
  legalVersion: daoyuanWikiLegalVersionSchema,
  consumerPolicyIds: sortedConsumerPolicyIdsSchema,
  cnf: z.strictObject({
    jkt: dpopJwkThumbprintSchema,
  }),
});

// Metadata is safe to inspect locally but cannot establish a grant's authenticity.
export function dpopGrantMetadata(payload: z.output<typeof dpopGrantClaimsSchema>) {
  if (payload.exp !== payload.iat + DPOP_GRANT_TTL_SECONDS) return null;
  return Object.freeze({
    jkt: payload.cnf.jkt,
    issuedAt: payload.iat,
    expiresAt: payload.exp,
    consumerPolicyIds: Object.freeze([...payload.consumerPolicyIds]),
    legalVersion: payload.legalVersion,
  });
}
export type DpopGrantMetadata = NonNullable<ReturnType<typeof dpopGrantMetadata>>;

export const dpopPollSecretSchema = z.string().regex(/^[A-Za-z0-9_-]{43,86}$/u);
export const dpopCompactJwtSchema = z.string()
  .regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u)
  .max(4_096);

/**
 * Unknown extension members are stripped so every boundary normalizes back to
 * the same three binding facts. HTTP request parsers separately reject
 * policy-like override fields such as audience, scope and TTL.
 */
const boundDpopAttemptDataSchema = z.object({
  attemptId: dpopAttemptIdSchema,
  consumerPolicyId: consumerPolicyIdSchema,
  jkt: dpopJwkThumbprintSchema,
  legalVersion: daoyuanWikiLegalVersionSchema,
});
export const boundDpopAttemptCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: DPOP_CONSUMER_SCHEMA_VERSION,
  dataSchema: boundDpopAttemptDataSchema,
});
const boundDpopAttemptEnvelopeSchema = boundDpopAttemptCodec.currentSchema;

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
    grant: dpopCompactJwtSchema,
  }),
]);

export const dpopAttemptCreateResponseCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: DPOP_CONSUMER_SCHEMA_VERSION,
  dataSchema: dpopAttemptCreateResponseDataSchema,
});
export const dpopAttemptResultRequestCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: DPOP_CONSUMER_SCHEMA_VERSION,
  dataSchema: dpopAttemptResultRequestDataSchema,
});
export const dpopAttemptResultResponseCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: DPOP_CONSUMER_SCHEMA_VERSION,
  dataSchema: dpopAttemptResultResponseDataSchema,
});

const dpopTokenExchangeErrorSchema = z.enum([
  'invalid-request',
  'invalid-dpop-proof',
  'reauth-required',
  'consumer-not-authorized',
  'rate-limited',
  'service-unavailable',
]);

const dpopTokenExchangeRequestDataSchema = z.strictObject({
  grant: dpopCompactJwtSchema,
  consumerPolicyId: consumerPolicyIdSchema,
});
const dpopTokenExchangeSuccessDataSchema = z.strictObject({
  consumerPolicyId: consumerPolicyIdSchema,
  tokenType: z.literal('DPoP'),
  accessToken: dpopCompactJwtSchema,
  expiresAt: canonicalIsoTimestampSchema,
});
const dpopTokenExchangeErrorDataSchema = z.strictObject({
  error: dpopTokenExchangeErrorSchema,
});

export const dpopTokenExchangeRequestCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: DPOP_CONSUMER_SCHEMA_VERSION,
  dataSchema: dpopTokenExchangeRequestDataSchema,
});
export const dpopTokenExchangeSuccessCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: DPOP_CONSUMER_SCHEMA_VERSION,
  dataSchema: dpopTokenExchangeSuccessDataSchema,
});
export const dpopTokenExchangeErrorCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: DPOP_CONSUMER_SCHEMA_VERSION,
  dataSchema: dpopTokenExchangeErrorDataSchema,
});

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
export type DpopTokenExchangeError = z.infer<typeof dpopTokenExchangeErrorSchema>;
export type DpopTokenExchangeRequest = z.infer<
  typeof dpopTokenExchangeRequestDataSchema
>;
export type DpopTokenExchangeSuccess = z.infer<
  typeof dpopTokenExchangeSuccessDataSchema
>;
export type DpopTokenExchangeErrorResponse = z.infer<
  typeof dpopTokenExchangeErrorDataSchema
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

export function encodeDpopTokenExchangeRequest(value: DpopTokenExchangeRequest) {
  return dpopTokenExchangeRequestCodec.encode(value);
}

export function decodeDpopTokenExchangeRequest(
  value: unknown,
): DpopTokenExchangeRequest | null {
  return decodedData(dpopTokenExchangeRequestCodec.safeDecode(value));
}

export function encodeDpopTokenExchangeSuccess(value: DpopTokenExchangeSuccess) {
  return dpopTokenExchangeSuccessCodec.encode(value);
}

export function decodeDpopTokenExchangeSuccess(
  value: unknown,
): DpopTokenExchangeSuccess | null {
  return decodedData(dpopTokenExchangeSuccessCodec.safeDecode(value));
}

export function encodeDpopTokenExchangeError(
  value: DpopTokenExchangeErrorResponse,
) {
  return dpopTokenExchangeErrorCodec.encode(value);
}

export function decodeDpopTokenExchangeError(
  value: unknown,
): DpopTokenExchangeErrorResponse | null {
  return decodedData(dpopTokenExchangeErrorCodec.safeDecode(value));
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

// Preview responses are authenticated projections of currently downloadable
// published artifacts. They share the existing reader authority, never an actor.
const WORKSHOP_ARTIFACT_READ_PATH =
  /^\/workshop\/api\/registry\/packages\/[^/]+\/releases\/[^/]+\/(?:artifact|entries\/[^/]+\/preview)$/u;

export function isDpopConsumerRequest(
  consumerPolicyId: ConsumerPolicyId,
  method: string,
  pathWithQuery: string,
): boolean {
  if (consumerPolicyId === WIKI_APPLAUSE_CONSUMER_POLICY_ID) {
    return isWikiApplauseConsumerRequest(method, pathWithQuery);
  }
  let url: URL;
  try {
    url = new URL(pathWithQuery, CONSUMER_REQUEST_BASE);
  } catch {
    return false;
  }
  return (
    url.origin === CONSUMER_REQUEST_BASE
    && `${url.pathname}${url.search}` === pathWithQuery
    && url.search === ''
    && url.hash === ''
    && (method.toUpperCase() === 'GET' || method.toUpperCase() === 'HEAD')
    && (
      WORKSHOP_ARTIFACT_READ_PATH.test(url.pathname)
      || url.pathname === '/workshop/api/registry/opening-directory'
    )
  );
}
