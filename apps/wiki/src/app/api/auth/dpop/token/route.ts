import {
  dpopTokenExchangeErrorCodec,
  dpopTokenExchangeSuccessCodec,
  encodeDpopTokenExchangeError,
  encodeDpopTokenExchangeSuccess,
  type DpopTokenExchangeError,
  type DpopTokenExchangeSuccess,
} from '@daoyuan/auth/contracts';
import {
  createRuntimeDpopSecurityRepository,
  exchangeDpopConsumerToken,
  parseDpopTokenExchangeRequest,
} from '@/modules/auth/dpop-consumer/server';
import {
  AUTH_NO_STORE_HEADERS,
  readDpopConsumerRuntimeConfig,
} from '@/modules/auth/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ERROR_STATUS: Readonly<Record<DpopTokenExchangeError, number>> =
  Object.freeze({
    'invalid-request': 400,
    'invalid-dpop-proof': 400,
    'reauth-required': 401,
    'consumer-not-authorized': 403,
    'rate-limited': 429,
    'service-unavailable': 503,
  });

function errorJson(
  error: DpopTokenExchangeError,
  retryAfterSeconds?: number,
): Response {
  const body = encodeDpopTokenExchangeError({ error });
  return Response.json(dpopTokenExchangeErrorCodec.currentSchema.parse(body), {
    status: ERROR_STATUS[error],
    headers: {
      ...AUTH_NO_STORE_HEADERS,
      ...(error === 'rate-limited' && retryAfterSeconds
        ? { 'Retry-After': String(retryAfterSeconds) }
        : {}),
    },
  });
}

function successJson(value: DpopTokenExchangeSuccess): Response {
  const body = encodeDpopTokenExchangeSuccess(value);
  return Response.json(dpopTokenExchangeSuccessCodec.currentSchema.parse(body), {
    headers: AUTH_NO_STORE_HEADERS,
  });
}

export async function POST(request: Request) {
  const parsed = await parseDpopTokenExchangeRequest(request);
  if (!parsed) return errorJson('invalid-request');

  try {
    const config = readDpopConsumerRuntimeConfig();
    const result = await exchangeDpopConsumerToken(
      request,
      parsed,
      config,
      createRuntimeDpopSecurityRepository(config.environment),
    );
    return result.kind === 'success'
      ? successJson(result.value)
      : errorJson(result.error, result.retryAfterSeconds);
  } catch {
    return errorJson('service-unavailable');
  }
}
