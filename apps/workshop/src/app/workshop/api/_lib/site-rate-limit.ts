import 'server-only';

import * as Effect from 'effect/Effect';

import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { parseConsumerSubjectRuntimeConfigSchema } from '@daoyuan/auth/consumer-subject/config';
import { derivePseudonymousConsumerSubject } from '@daoyuan/auth/server/dpop-consumer';
import type { WorkshopRequestAdmission } from '@daoyuan/workshop-governance/identity/server/read-only-identity';
import { WorkshopHttpRejection } from '@daoyuan/workshop-observability/failure';
import { mapAndReportWorkshopHttpFailure } from '@daoyuan/workshop-observability/server/reporter';
import { workshopOperatorConsumerIdentity } from '@daoyuan/workshop-governance/identity/server/operator-credential';

import { admitWorkshopSiteRequest } from '@/platform/providers/site-rate-limit';
import { WORKSHOP_ADMIN_API_NO_STORE_HEADERS } from './http';

function quotaResponse(request: Request, status: 429 | 503, retryAfterSeconds: number): Response {
  const headers = {
    ...WORKSHOP_ADMIN_API_NO_STORE_HEADERS,
    'Retry-After': String(retryAfterSeconds),
    'Content-Type': 'application/json; charset=utf-8',
  };
  const data = status === 429
    ? { code: 'RATE_LIMITED', message: 'Too many requests. Try again later.' }
    : { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop service is temporarily unavailable.' };
  return new Response(
    request.method === 'HEAD' ? null : JSON.stringify({ schemaVersion: 1, data }),
    { status, headers },
  );
}

const admitVerifiedIdentity = Effect.fn('workshop.site-rate-limit.admit-identity')(function* (
  request: Request,
  credential: Parameters<WorkshopRequestAdmission>[1],
  environment: Parameters<WorkshopRequestAdmission>[2],
) {
  const admission = yield* Effect.gen(function* () {
    const identity = credential.kind === 'operator' ? workshopOperatorConsumerIdentity(credential.subject) : credential.subject;
    const config = parseConsumerSubjectRuntimeConfigSchema(environment).config;
    if (!config) return yield* Effect.fail(new Error('Workshop consumer subject configuration is unavailable'));
    const subject = derivePseudonymousConsumerSubject(identity, config);
    return yield* portStep(() => admitWorkshopSiteRequest(subject, environment));
  }).pipe(
    failWithRecordedDefects,
    Effect.mapError((error) => new WorkshopHttpRejection(mapAndReportWorkshopHttpFailure(
      error, 'identity', 'admit_site_request',
      () => ({
        response: quotaResponse(request, 503, 5),
        status: 503,
        code: 'SERVICE_UNAVAILABLE',
      }),
      request,
    ), { cause: error })),
  );
  if (!admission.allowed) {
    return yield* Effect.fail(new WorkshopHttpRejection(quotaResponse(request, 429, admission.retryAfterSeconds)));
  }
});

const admissions = new WeakMap<Request, Promise<void>>();

/** One charge per external API request even when a handler needs its actor more than once. */
export const admitWorkshopApiIdentity: WorkshopRequestAdmission = (request, credential, environment) => {
  let admission = admissions.get(request);
  if (!admission) {
    admission = runPromise(admitVerifiedIdentity(request, credential, environment));
    // eslint-disable-next-line daoyuan-isolate/settled-isolate-state -- keyed by its own Request: only that request's handlers can reach the admission.
    admissions.set(request, admission);
  }
  return admission;
};
