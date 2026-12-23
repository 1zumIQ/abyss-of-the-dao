import 'server-only';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { readFailureFacts, readInterruption } from '@daoyuan/monitoring/failure-facts';
import { createRepeatedFailures } from '@daoyuan/monitoring/repeated-failures';
import { traceOperation } from '@daoyuan/monitoring/tracing';
import { parseCanonicalIsoTimestamp } from '@daoyuan/schema/text';

import {
  applausePostResponseCodec,
  type ApplauseErrorCode,
} from '@daoyuan/applause/protocol';
import { getBeijingPeriods } from '@daoyuan/applause/domain';
import type { ApplauseEnvironment, ApplauseRepository } from '@daoyuan/applause/application';
import {
  encodeRankingSnapshot,
  type RankingSnapshot,
} from '@daoyuan/applause/server/ranking-cache';
import type { ApplauseRankingSnapshots } from '@daoyuan/applause/server/ranking-snapshots';
import { parseApplausePostRequest, parseApplauseQuotaRequest } from './request';
import {
  applauseErrorResponse,
  applausePostSuccessResponse,
  applauseQuotaResponse,
  applauseSuccessResponse,
  type ApplauseCdnCacheHeaders,
} from './response';
import type { DpopSecurityFailure } from '@daoyuan/auth/wiki/dpop-consumer';

/** The Applause runtime services a deployment composes for its HTTP handlers. */
export type ApplauseRuntimeServices = {
  config: Readonly<{ environment: ApplauseEnvironment }>;
  repository: ApplauseRepository;
  rankingSnapshots: ApplauseRankingSnapshots;
  admitSiteRequest(subject: string): Promise<
    { allowed: true } | { allowed: false; retryAfterSeconds: number }
  >;
  authenticateAccount(request: Request): Promise<
    | { identifier: string }
    | ({ unavailable: true } & (DpopSecurityFailure | { stage: 'config'; reason: 'invalid-config'; cause?: unknown }))
    | null
  >;
};

type ApplauseRankingServices = Pick<ApplauseRuntimeServices, 'config' | 'rankingSnapshots'>;

type ApplauseRouteName = 'write' | 'quota' | 'rankings' | 'weekly-rankings';
type ApplauseMethodContract = 'write' | 'rankings';
type FailureStage =
  | DpopSecurityFailure['stage']
  | 'authentication'
  | 'auth-rate-limit'
  | 'config'
  | 'read-store'
  | 'response'
  | 'write-limit'
  | 'write-store';

/** Each route's operation, the name its failures are recorded under. */
const APPLAUSE_OPERATIONS = {
  write: 'apply_applause',
  quota: 'read_applause_quota',
  rankings: 'read_applause_rankings',
  'weekly-rankings': 'read_applause_weekly_rankings',
} as const satisfies Record<ApplauseRouteName, string>;

/** The owner's facts; the deployment's failure record derives the rest from the error. */
export type ApplauseFailureLog = {
  event: 'applause_api_failure';
  environment: ApplauseEnvironment | 'invalid';
  operation: (typeof APPLAUSE_OPERATIONS)[ApplauseRouteName];
  route: ApplauseRouteName;
  method: 'GET' | 'HEAD' | 'POST' | 'OTHER';
  stage: FailureStage;
  /** The step's own reason, else the one its error states. */
  reason?: string;
  errorCode: Extract<ApplauseErrorCode, 'RATE_LIMITED' | 'SERVICE_UNAVAILABLE'>;
  /** Fraction of these outcomes that are recorded; absent when every one is. */
  sampleRate?: number;
  /** Identical service failures answered without a record since the previous record. */
  suppressedRecords?: number;
};

type HandlerDependencies = {
  getRankingServices: () => ApplauseRankingServices;
  getRuntimeServices: () => ApplauseRuntimeServices;
  now: () => Date;
  random: () => number;
  /**
   * A rate limit is a `warning`; a failed service is an `error`. A response
   * carries no failure ID, because the record of its failure may be suppressed.
   */
  logFailure: (record: ApplauseFailureLog, error?: unknown, level?: 'error' | 'warning') => void;
  /** Admits a browser write; the deployment decides which origins it trusts. */
  isAttestedBrowserWrite: (request: Request) => boolean;
  /** The deployment's CDN directives for a shared Cache-Control value. */
  cdnCacheHeaders: ApplauseCdnCacheHeaders;
  monotonicNow: () => number;
};

const RATE_LIMIT_LOG_SAMPLE_RATE = 0.01;

const defaultDependencies = {
  now: () => new Date(),
  random: Math.random,
  monotonicNow: () => performance.now(),
} satisfies Partial<HandlerDependencies>;

/** What a deployment supplies to the handlers; clocks and sampling default to the runtime's. */
type RequiredHandlerDependency =
  | 'getRankingServices'
  | 'getRuntimeServices'
  | 'logFailure'
  | 'isAttestedBrowserWrite'
  | 'cdnCacheHeaders';
export type ApplauseHandlerDependencies = Pick<HandlerDependencies, RequiredHandlerDependency>
  & Partial<Omit<HandlerDependencies, RequiredHandlerDependency>>;

function rankingSnapshotResponse(
  cdnCacheHeaders: ApplauseCdnCacheHeaders,
  snapshot: RankingSnapshot,
  responseAt: Date,
  head: boolean,
  request: Request,
): Response {
  const snapshotAtMs = parseCanonicalIsoTimestamp(snapshot.asOf);
  const responseAtMs = responseAt.getTime();
  if (snapshotAtMs === null || !Number.isFinite(responseAtMs) || snapshotAtMs > responseAtMs) {
    throw new Error('Applause ranking snapshot is newer than its response');
  }
  const ageSeconds = Math.ceil((responseAtMs - snapshotAtMs) / 1_000);
  return applauseSuccessResponse(request, encodeRankingSnapshot(snapshot), head, ageSeconds, cdnCacheHeaders);
}

function hasQueryParameters(request: Request): boolean {
  return new URL(request.url).searchParams.size > 0;
}

function logMethod(method: string): ApplauseFailureLog['method'] {
  return method === 'GET' || method === 'HEAD' || method === 'POST' ? method : 'OTHER';
}

/** One request of a route, as its failure records name it. */
type RouteRun = {
  readonly route: ApplauseRouteName;
  readonly method: string;
  readonly head: boolean;
  /** `invalid` until the runtime configuration was read. */
  environment: ApplauseFailureLog['environment'];
};

type StageFailure = Readonly<{ stage: FailureStage; reason?: string; error?: unknown }>;

/** A step answered the request; the steps after it do not run. */
class RequestAnswered extends Data.TaggedError('ApplauseRequestAnswered')<{ readonly response: Response }> {}

function answer(response: Response): Effect.Effect<never, RequestAnswered> {
  return Effect.fail(new RequestAnswered({ response }));
}

export function createApplauseHandlers(overrides: ApplauseHandlerDependencies) {
  const deps: HandlerDependencies = { ...defaultDependencies, ...overrides };
  const once = createRepeatedFailures<void>(deps.monotonicNow);

  function report(
    run: RouteRun,
    errorCode: ApplauseFailureLog['errorCode'],
    { stage, reason: named, error }: StageFailure,
    level: 'error' | 'warning',
  ): void {
    const reason = named ?? readFailureFacts(error)?.reason;
    const record: ApplauseFailureLog = {
      event: 'applause_api_failure',
      environment: run.environment,
      operation: APPLAUSE_OPERATIONS[run.route],
      route: run.route,
      method: logMethod(run.method),
      stage,
      errorCode,
      ...(reason === undefined ? {} : { reason }),
    };
    if (errorCode === 'RATE_LIMITED') {
      if (deps.random() < RATE_LIMIT_LOG_SAMPLE_RATE) {
        deps.logFailure({ ...record, sampleRate: RATE_LIMIT_LOG_SAMPLE_RATE }, error, level);
      }
      return;
    }
    once([record.environment, record.route, record.method, stage, reason].join(':'), (suppressedRecords) => {
      deps.logFailure(suppressedRecords === 0 ? record : { ...record, suppressedRecords }, error, level);
    });
  }

  /** Records a failed service and answers the request with its 503. */
  function unavailable(run: RouteRun, failure: StageFailure): Effect.Effect<never, RequestAnswered> {
    return Effect.suspend(() => {
      report(run, 'SERVICE_UNAVAILABLE', failure, 'error');
      return answer(applauseErrorResponse({
        status: 503,
        code: 'SERVICE_UNAVAILABLE',
        retryAfterSeconds: 60,
        head: run.head,
      }));
    });
  }

  function openServices<Services extends Pick<ApplauseRuntimeServices, 'config'>>(
    run: RouteRun,
    open: () => Services,
  ): Effect.Effect<Services, RequestAnswered> {
    return Effect.try({ try: open, catch: (error) => error }).pipe(
      Effect.tap((services) => Effect.sync(() => { run.environment = services.config.environment; })),
      Effect.catch((error) => unavailable(run, { stage: 'config', error })),
    );
  }

  /** The store's answer, traced as `trace`. */
  function callStore<A>(
    run: RouteRun,
    stage: 'read-store' | 'write-store',
    trace: string,
    call: () => Promise<A>,
  ): Effect.Effect<A, RequestAnswered> {
    return portStep(() => traceOperation(trace, call)).pipe(
      Effect.catch((error) => unavailable(run, { stage, error })),
    );
  }

  /** The success response of a stored answer; one it cannot be built from is unavailable. */
  function encodeResponse(run: RouteRun, encode: () => Response): Effect.Effect<Response, RequestAnswered> {
    return Effect.try({ try: encode, catch: (error) => error }).pipe(
      Effect.catch((error) => unavailable(run, { stage: 'response', error })),
    );
  }

  /** The identifier of the request's account, once the site quota admitted it. */
  const requireAccount = Effect.fn('applause.require_account')(function* (
    run: RouteRun,
    services: ApplauseRuntimeServices,
    request: Request,
  ): Effect.fn.Return<string, RequestAnswered> {
    const { head } = run;
    const account = yield* portStep(() => services.authenticateAccount(request)).pipe(
      Effect.catch((error) => unavailable(run, { stage: 'authentication', reason: 'authentication-failed', error })),
    );
    if (!account) return yield* answer(applauseErrorResponse({ status: 401, code: 'UNAUTHORIZED', head }));
    if ('unavailable' in account) {
      return yield* unavailable(run, { stage: account.stage, reason: account.reason, error: account.cause });
    }
    const admission = yield* portStep(() => services.admitSiteRequest(account.identifier)).pipe(
      Effect.catch((error) => unavailable(run, {
        stage: 'auth-rate-limit', reason: readInterruption(error) ?? 'store-unavailable', error,
      })),
    );
    if (!admission.allowed) {
      report(run, 'RATE_LIMITED', { stage: 'auth-rate-limit' }, 'warning');
      return yield* answer(applauseErrorResponse({
        status: 429,
        code: 'RATE_LIMITED',
        retryAfterSeconds: admission.retryAfterSeconds,
        head,
      }));
    }
    return account.identifier;
  });

  /** Runs a route's steps for one request; the step that answered it early decides its response. */
  function route<Name extends ApplauseRouteName>(
    name: Name,
    span: string,
    steps: (run: RouteRun, request: Request) => Generator<Effect.Effect<unknown, RequestAnswered>, Response, never>,
  ): (request: Request, head?: boolean) => Promise<Response> {
    const respond = Effect.fn(span)(steps);
    return (request, head = false) => runPromise(
      respond({ route: name, method: request.method, head, environment: 'invalid' }, request).pipe(
        Effect.catchTag('ApplauseRequestAnswered', ({ response }) => Effect.succeed(response)),
      ),
    );
  }

  const rankingsGetOf = (
    name: Extract<ApplauseRouteName, 'rankings' | 'weekly-rankings'>,
    span: string,
    trace: 'wiki.applause.read_rankings' | 'wiki.applause.read_weekly',
    read: (snapshots: ApplauseRankingSnapshots, asOf: Date) => Promise<RankingSnapshot>,
  ) => route(name, span, function* (run, request) {
    if (hasQueryParameters(request)) {
      return applauseErrorResponse({ status: 400, code: 'INVALID_REQUEST', head: run.head });
    }
    const services = yield* openServices(run, deps.getRankingServices);
    // The snapshot service binds the snapshot to this instant's periods.
    const snapshot = yield* callStore(run, 'read-store', trace, () => read(services.rankingSnapshots, deps.now()));
    return yield* encodeResponse(run, () => (
      rankingSnapshotResponse(deps.cdnCacheHeaders, snapshot, deps.now(), run.head, request)
    ));
  });

  const quotaGet = route('quota', 'applause.quota_get', function* (run, request) {
    const parsed = parseApplauseQuotaRequest(request);
    if (!parsed.ok) return applauseErrorResponse({ status: 400, code: 'INVALID_REQUEST', head: run.head });
    const services = yield* openServices(run, deps.getRuntimeServices);
    const identifier = yield* requireAccount(run, services, request);
    const quota = yield* callStore(run, 'read-store', 'wiki.applause.read_quota', () => (
      services.repository.readQuota(identifier, parsed.characterId)
    ));
    return yield* encodeResponse(run, () => applauseQuotaResponse(quota, deps.cdnCacheHeaders));
  });

  const post = route('write', 'applause.post', function* (run, request) {
    // Browser attestation before body read / Redis: reject cross-origin and
    // header-less scripts without spending parse or Upstash budget.
    if (!deps.isAttestedBrowserWrite(request)) return applauseErrorResponse({ status: 403, code: 'FORBIDDEN' });
    const services = yield* openServices(run, deps.getRuntimeServices);
    const identifier = yield* requireAccount(run, services, request);
    const appliedAt = deps.now();
    const parsed = yield* parseApplausePostRequest(request);
    if (!parsed.ok) return applauseErrorResponse({ status: parsed.status, code: parsed.code });

    const periods = getBeijingPeriods(appliedAt);
    const result = yield* callStore(run, 'write-store', 'wiki.applause.apply', () => (
      services.repository.apply(parsed.value.increments, periods, identifier)
    ));
    if (result.kind === 'global-rate-limited') {
      report(run, 'SERVICE_UNAVAILABLE', { stage: 'write-limit' }, 'warning');
      return applauseErrorResponse({
        status: 503,
        code: 'SERVICE_UNAVAILABLE',
        retryAfterSeconds: Math.min(60, Math.max(1, Math.ceil(result.retryAfterMs / 1_000))),
      });
    }
    if (result.kind === 'quota-rate-limited') {
      report(run, 'RATE_LIMITED', { stage: 'write-limit' }, 'warning');
      return applauseErrorResponse({ status: 429, code: 'RATE_LIMITED', quota: result.quota });
    }
    return yield* encodeResponse(run, () => applausePostSuccessResponse(
      applausePostResponseCodec.encode({
        appliedAt: appliedAt.toISOString(),
        timezone: 'Asia/Shanghai',
        periods,
        applied: result.applied,
      }),
      result.quota,
    ));
  });

  return {
    weeklyGet: rankingsGetOf('weekly-rankings', 'applause.weekly_get', 'wiki.applause.read_weekly', (snapshots, asOf) => (
      snapshots.readWeekly(asOf)
    )),
    rankingsGet: rankingsGetOf('rankings', 'applause.rankings_get', 'wiki.applause.read_rankings', (snapshots, asOf) => (
      snapshots.readFull(asOf)
    )),
    quotaGet,
    post: (request: Request) => post(request),
  };
}

export function applauseMethodNotAllowed(
  contract: ApplauseMethodContract,
  method: string,
): Response {
  return applauseErrorResponse({
    status: 405,
    code: 'METHOD_NOT_ALLOWED',
    allow: contract === 'write' ? 'POST' : 'GET, HEAD',
    head: method === 'HEAD',
  });
}
