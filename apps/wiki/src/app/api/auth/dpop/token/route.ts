import {
  AUTH_FAILURE_ID_HEADER,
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
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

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
  return Response.json(body, {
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
  return Response.json(body);
}

export const POST = defineAuthRoute({
  operation: 'exchange_dpop_token',
  // DPoP clients read the token exchange error envelope, not the Auth one.
  unavailable: (failureId) => errorJson('service-unavailable', undefined, failureId),
  handler(request, { stage, fail }) {
    return runPromise(Effect.gen(function* () {
      stage('exchange');
      const parsed = yield* portStep(() => parseDpopTokenExchangeRequest(request));
      if (!parsed) return errorJson('invalid-request');
      const config = readDpopConsumerRuntimeConfig();
      const result = yield* portStep(() => exchangeDpopConsumerToken(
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
      ));
      if (result.kind === 'error' && result.error === 'service-unavailable') return fail(result.cause);
      return result.kind === 'success'
        ? successJson(result.value)
        : errorJson(result.error, result.retryAfterSeconds);
    }));
  },
});
