import 'server-only';

import {
  boundDpopAttemptCodec,
  dpopAttemptResultRequestCodec,
  dpopTokenExchangeRequestCodec,
  type BoundDpopAttemptEnvelope,
  type DpopAttemptResultRequest,
  type DpopTokenExchangeRequest,
} from '@daoyuan/auth/contracts';
import {
  contentLengthExceedsLimit,
  hasIdentityContentEncoding,
  parseUtf8Json,
  readBoundedRequestBody,
} from '@/platform/http';
import { z } from 'zod';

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

function supportedJsonContentType(value: string | null): boolean {
  if (!value) return false;
  return /^application\/json(?:\s*;\s*charset=(?:utf-8|"utf-8"))?$/iu.test(value);
}

async function readDpopBody(request: Request): Promise<unknown | null> {
  if (contentLengthExceedsLimit(
    request.headers.get('content-length'),
    MAX_DPOP_ATTEMPT_BODY_BYTES,
  )) return null;
  if (!hasIdentityContentEncoding(request.headers.get('content-encoding'))) return null;
  if (!supportedJsonContentType(request.headers.get('content-type'))) return null;

  let body: Awaited<ReturnType<typeof readBoundedRequestBody>>;
  try {
    body = await readBoundedRequestBody(request, MAX_DPOP_ATTEMPT_BODY_BYTES);
  } catch {
    return null;
  }
  if (!body || body === 'too-large') return null;
  try {
    return parseUtf8Json(body);
  } catch {
    return null;
  }
}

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

export async function parseDpopAttemptCreateRequest(
  request: Request,
): Promise<BoundDpopAttemptEnvelope | null> {
  const value = await readDpopBody(request);
  if (value === null) return null;
  const guarded = policyOverrideGuardSchema.safeParse(value);
  if (!guarded.success) return null;
  const decoded = boundDpopAttemptCodec.safeDecode(guarded.data);
  return decoded.success ? decoded.data : null;
}

export async function parseDpopAttemptResultRequest(
  request: Request,
): Promise<DpopAttemptResultRequest | null> {
  const value = await readDpopBody(request);
  if (value === null) return null;
  const guarded = policyOverrideGuardSchema.safeParse(value);
  if (!guarded.success) return null;
  const decoded = dpopAttemptResultRequestCodec.safeDecode(guarded.data);
  return decoded.success ? decoded.data.data : null;
}

export async function parseDpopTokenExchangeRequest(
  request: Request,
): Promise<DpopTokenExchangeRequest | null> {
  const value = await readDpopBody(request);
  if (value === null) return null;
  const decoded = dpopTokenExchangeRequestCodec.safeDecode(value);
  return decoded.success ? decoded.data.data : null;
}
