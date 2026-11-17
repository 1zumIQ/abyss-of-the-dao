import {
  AUTH_FAILURE_ID_HEADER,
  dpopTokenExchangeErrorCodec,
  dpopTokenExchangeSuccessCodec,
  encodeDpopTokenExchangeError,
  encodeDpopTokenExchangeSuccess,
  type DpopTokenExchangeError,
  type DpopTokenExchangeSuccess,
} from '@daoyuan/auth/contracts';
import {
  exchangeDpopConsumerToken,
  parseDpopTokenExchangeRequest,
} from '@daoyuan/auth/wiki/dpop-consumer';
import {
  defineAuthRoute,
  readDpopConsumerRuntimeConfig,
} from '@/platform/auth/server';
import { createRuntimeDpopReplayPort } from '@/platform/auth/repositories';
import { admitWikiSiteRequest } from '@/platform/auth/site-rate-limit';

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
  failureId?: string,
): Response {
  const body = encodeDpopTokenExchangeError({ error });
  return Response.json(dpopTokenExchangeErrorCodec.currentSchema.parse(body), {
    status: ERROR_STATUS[error],
    headers: {
      ...(failureId === undefined ? {} : { [AUTH_FAILURE_ID_HEADER]: failureId }),
      ...(error === 'rate-limited' && retryAfterSeconds
        ? { 'Retry-After': String(retryAfterSeconds) }
        : {}),
    },
  });
}

function successJson(value: DpopTokenExchangeSuccess): Response {
  const body = encodeDpopTokenExchangeSuccess(value);
  return Response.json(dpopTokenExchangeSuccessCodec.currentSchema.parse(body));
}

export const POST = defineAuthRoute({
  operation: 'exchange_dpop_token',
  // DPoP clients read the token exchange error envelope, not the Auth one.
  unavailable: (failureId) => errorJson('service-unavailable', undefined, failureId),
  async handler(request, { stage, fail }) {
    stage('exchange');
    const parsed = await parseDpopTokenExchangeRequest(request);
    if (!parsed) return errorJson('invalid-request');
    const config = readDpopConsumerRuntimeConfig();
    const result = await exchangeDpopConsumerToken(
      request,
      parsed,
      config,
      {
        replay: createRuntimeDpopReplayPort(config.environment),
        admitSiteRequest(subject) {
          stage('admit_site_request');
          return admitWikiSiteRequest(subject, config.environment);
        },
      },
    );
    if (result.kind === 'error' && result.error === 'service-unavailable') return fail(result.cause);
    return result.kind === 'success'
      ? successJson(result.value)
      : errorJson(result.error, result.retryAfterSeconds);
  },
});
