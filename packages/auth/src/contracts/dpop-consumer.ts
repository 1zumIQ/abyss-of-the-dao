import {
  createSingleVersionEnvelopeCodec,
  type SchemaEnvelope,
} from '@daoyuan/schema/versioned-envelope';
import type { RuntimeEnvironment } from '@daoyuan/schema/runtime-environment';
import { canonicalIsoTimestampSchema } from '@daoyuan/schema/text';
import * as z from 'zod';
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
/** The `jti` of a DPoP proof, which the server accepts once. */
export const dpopProofIdSchema = z.string().regex(/^[A-Za-z0-9_-]{22,128}$/u);

const jwkCoordinateSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/u);
/** The public keys a proof header may carry. Strict objects refuse private members. */
export const publicP256JwkSchema = z.strictObject({
  crv: z.literal('P-256'),
  kty: z.literal('EC'),
  x: jwkCoordinateSchema,
  y: jwkCoordinateSchema,
});
export const publicEd25519JwkSchema = z.strictObject({
  crv: z.literal('Ed25519'),
  kty: z.literal('OKP'),
  x: jwkCoordinateSchema,
});
export type PublicP256Jwk = Readonly<z.infer<typeof publicP256JwkSchema>>;
export type PublicEd25519Jwk = Readonly<z.infer<typeof publicEd25519JwkSchema>>;

/** The issuer of every token Auth seals or signs in one environment. */
export function authTokenIssuer(environment: RuntimeEnvironment): `daoyuan:${RuntimeEnvironment}` {
  return `daoyuan:${environment}`;
}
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
 * the same binding facts. HTTP request parsers separately reject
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

/** The status each exchange error answers with; the browser refuses an error under any other. */
export const DPOP_TOKEN_EXCHANGE_ERROR_STATUS = {
  'invalid-request': 400,
  'invalid-dpop-proof': 400,
  'reauth-required': 401,
  'consumer-not-authorized': 403,
  'rate-limited': 429,
  'service-unavailable': 503,
} as const satisfies Record<z.infer<typeof dpopTokenExchangeErrorSchema>, number>;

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

/** Whether one of the page's grants covers the consumer. A Cookie session covers every consumer. */
export function hasConsumerAuthorization(
  authorizations: readonly Readonly<{ consumerPolicyId: ConsumerPolicyId }>[],
  consumerPolicyId: ConsumerPolicyId,
): boolean {
  return authorizations.some((authorization) => authorization.consumerPolicyId === consumerPolicyId);
}

/** Whether two attempts bind the same facts. The completion script compares them again atomically. */
export function sameBoundDpopAttempt(left: BoundDpopAttempt, right: BoundDpopAttempt): boolean {
  return left.attemptId === right.attemptId
    && left.consumerPolicyId === right.consumerPolicyId
    && left.jkt === right.jkt
    && left.legalVersion === right.legalVersion;
}

export function encodeBoundDpopAttempt(value: BoundDpopAttempt): BoundDpopAttemptEnvelope {
  return boundDpopAttemptCodec.encode(value);
}

export function encodeDpopAttemptCreateResponse(value: DpopAttemptCreateResponse) {
  return dpopAttemptCreateResponseCodec.encode(value);
}

export function encodeDpopAttemptResultRequest(value: DpopAttemptResultRequest) {
  return dpopAttemptResultRequestCodec.encode(value);
}

export function encodeDpopAttemptResultResponse(value: DpopAttemptResultResponse) {
  return dpopAttemptResultResponseCodec.encode(value);
}

export function encodeDpopTokenExchangeRequest(value: DpopTokenExchangeRequest) {
  return dpopTokenExchangeRequestCodec.encode(value);
}

export function encodeDpopTokenExchangeSuccess(value: DpopTokenExchangeSuccess) {
  return dpopTokenExchangeSuccessCodec.encode(value);
}

export function encodeDpopTokenExchangeError(
  value: DpopTokenExchangeErrorResponse,
) {
  return dpopTokenExchangeErrorCodec.encode(value);
}

type ConsumerResource = Readonly<{
  method: 'GET' | 'HEAD' | 'POST';
  /** A `:name` segment stands for any non-empty segment; it grants nothing by itself. */
  pathTemplate: string;
  query: 'forbidden' | 'resource-defined';
}>;

const APPLAUSE_QUOTA_PATH = '/api/v1/characters/applause/quota';
const RELEASE_PATH = '/workshop/api/registry/packages/:packageId/releases/:version';
const OPENING_DIRECTORY_PATH = '/workshop/api/registry/opening-directory';

/**
 * Every request each consumer may make. The browser refuses any other before
 * it exchanges a token, and the resource server refuses it again.
 */
const CONSUMER_RESOURCES: Readonly<Record<ConsumerPolicyId, readonly ConsumerResource[]>> = {
  [WIKI_APPLAUSE_CONSUMER_POLICY_ID]: [
    { method: 'POST', pathTemplate: '/api/v1/characters/applause', query: 'forbidden' },
    { method: 'GET', pathTemplate: APPLAUSE_QUOTA_PATH, query: 'resource-defined' },
    { method: 'HEAD', pathTemplate: APPLAUSE_QUOTA_PATH, query: 'resource-defined' },
  ],
  // Preview responses are authenticated projections of currently downloadable
  // published artifacts. They share the existing reader authority, never an actor.
  [WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID]: [
    { method: 'GET', pathTemplate: `${RELEASE_PATH}/artifact`, query: 'forbidden' },
    { method: 'HEAD', pathTemplate: `${RELEASE_PATH}/artifact`, query: 'forbidden' },
    { method: 'GET', pathTemplate: `${RELEASE_PATH}/entries/:entryId/preview`, query: 'forbidden' },
    { method: 'HEAD', pathTemplate: `${RELEASE_PATH}/entries/:entryId/preview`, query: 'forbidden' },
    { method: 'GET', pathTemplate: OPENING_DIRECTORY_PATH, query: 'forbidden' },
    { method: 'HEAD', pathTemplate: OPENING_DIRECTORY_PATH, query: 'forbidden' },
  ],
};

const CONSUMER_REQUEST_BASE = 'https://daoyuan.invalid';

function pathTemplateMatches(pathname: string, template: string): boolean {
  const pathnameSegments = pathname.split('/');
  const templateSegments = template.split('/');
  return pathnameSegments.length === templateSegments.length
    && templateSegments.every((segment, index) => (
      segment.startsWith(':')
        ? pathnameSegments[index].length > 0
        : pathnameSegments[index] === segment
    ));
}

/** Whether the consumer may make this request, given its canonical path with its query. */
export function isDpopConsumerRequest(
  consumerPolicyId: ConsumerPolicyId,
  method: string,
  pathWithQuery: string,
): boolean {
  let url: URL;
  try {
    url = new URL(pathWithQuery, CONSUMER_REQUEST_BASE);
  } catch {
    return false;
  }
  if (
    url.origin !== CONSUMER_REQUEST_BASE
    || url.hash !== ''
    || `${url.pathname}${url.search}` !== pathWithQuery
  ) return false;
  const normalizedMethod = method.toUpperCase();
  return CONSUMER_RESOURCES[consumerPolicyId].some((resource) => (
    resource.method === normalizedMethod
    && (resource.query === 'resource-defined' || url.search === '')
    && pathTemplateMatches(url.pathname, resource.pathTemplate)
  ));
}
