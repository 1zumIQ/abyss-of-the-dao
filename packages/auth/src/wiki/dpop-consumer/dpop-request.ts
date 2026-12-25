import 'server-only';

import {
  boundDpopAttemptCodec,
  dpopAttemptResultRequestCodec,
  dpopTokenExchangeRequestCodec,
  type BoundDpopAttemptEnvelope,
  type DpopAttemptResultRequest,
  type DpopTokenExchangeRequest,
} from '@daoyuan/auth/contracts';
import { jsonRequestBody, type RequestBodyReadFailed } from '@daoyuan/http/request-body';
import * as z from 'zod';
import * as Effect from 'effect/Effect';

const MAX_DPOP_ATTEMPT_BODY_BYTES = 8_192;
const POLICY_OVERRIDE_FIELDS = new Set([
  'audience',
  'scope',
  'ttl',
  'tokenTtlSeconds',
  'attemptTtlSeconds',
  'method',
  'methods',
  'path',
  'paths',
  'quota',
  'rateLimit',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function containsPolicyOverride(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (Object.keys(value).some((key) => POLICY_OVERRIDE_FIELDS.has(key))) return true;
  return isRecord(value.data)
    && Object.keys(value.data).some((key) => POLICY_OVERRIDE_FIELDS.has(key));
}

const policyOverrideGuardSchema = z.unknown().superRefine((value, context) => {
  if (!containsPolicyOverride(value)) return;
  context.addIssue({
    code: 'custom',
    message: 'Client policy overrides are forbidden',
  });
});

export const parseDpopAttemptCreateRequest = Effect.fn('auth.parse-dpop-attempt-create-request')(function* (
  request: Request,
): Effect.fn.Return<BoundDpopAttemptEnvelope | null, RequestBodyReadFailed> {
  const value = yield* jsonRequestBody(request, MAX_DPOP_ATTEMPT_BODY_BYTES);
  const guarded = policyOverrideGuardSchema.safeParse(value);
  if (!guarded.success) return null;
  const decoded = boundDpopAttemptCodec.safeDecode(guarded.data);
  return decoded.success ? decoded.data : null;
});

export const parseDpopAttemptResultRequest = Effect.fn('auth.parse-dpop-attempt-result-request')(function* (
  request: Request,
): Effect.fn.Return<DpopAttemptResultRequest | null, RequestBodyReadFailed> {
  const value = yield* jsonRequestBody(request, MAX_DPOP_ATTEMPT_BODY_BYTES);
  const guarded = policyOverrideGuardSchema.safeParse(value);
  if (!guarded.success) return null;
  const decoded = dpopAttemptResultRequestCodec.safeDecode(guarded.data);
  return decoded.success ? decoded.data.data : null;
});

export const parseDpopTokenExchangeRequest = Effect.fn('auth.parse-dpop-token-exchange-request')(function* (
  request: Request,
): Effect.fn.Return<DpopTokenExchangeRequest | null, RequestBodyReadFailed> {
  const value = yield* jsonRequestBody(request, MAX_DPOP_ATTEMPT_BODY_BYTES);
  const decoded = dpopTokenExchangeRequestCodec.safeDecode(value);
  return decoded.success ? decoded.data.data : null;
});
