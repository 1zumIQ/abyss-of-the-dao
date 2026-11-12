import 'server-only';
import {
  readFailurePhase,
  readRuntimeFailureFacts,
  type FailurePhase,
  type RuntimeFailureFacts,
} from '@daoyuan/monitoring/failure-phase';
import { traceOperation } from '@daoyuan/monitoring/tracing';

import {
  APPLAUSE_SCHEMA_VERSION,
  encodeApplausePostResponse,
  encodeApplauseRankingResponse,
  encodeApplauseWeeklyResponse,
  type ApplauseErrorCode,
  type ApplauseRankingResponse,
  type ApplauseWeeklySnapshot,
  type EncodedApplauseRankingResponse,
  type EncodedApplauseWeeklyResponse,
  parseCanonicalIsoTimestamp,
} from '@daoyuan/applause/protocol';
import { getBeijingPeriods } from '@daoyuan/applause/domain';
import type { ApplauseEnvironment, ApplauseRepository } from '@daoyuan/applause/application';
import { BoundedExpiryCache } from '@daoyuan/applause/server/expiry-cache';
import {
  getApplauseRankingCacheTag,
  getApplauseRankingSnapshotFreshUntilMs,
} from '@daoyuan/applause/server/ranking-cache';
import type { ApplauseRankingSnapshots } from '@daoyuan/applause/server/ranking-snapshots';
import { parseApplausePostRequest, parseApplauseQuotaRequest } from './request';
import {
  applauseErrorResponse,
  applausePostSuccessResponse,
  applauseQuotaResponse,
  applauseSuccessResponse,
  getApplauseQuotaResponseMetadata,
  getApplauseSuccessCachePolicy,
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
type ApplauseEnvironmentContext = Pick<ApplauseRuntimeServices, 'config'>;

type ApplauseRouteName = 'write' | 'quota' | 'rankings' | 'weekly-rankings';
type ApplauseMethodContract = 'write' | 'rankings';
type FailureStage =
  | DpopSecurityFailure['stage']
  | 'authentication'
  | 'auth-rate-limit'
  | 'config'
  | 'read-store'
  | 'write-limit'
  | 'write-store';

export type ApplauseFailureLog = Partial<FailurePhase> & Partial<RuntimeFailureFacts> & {
  event: 'applause_api_failure';
  environment: ApplauseEnvironment | 'invalid';
  route: ApplauseRouteName;
  method: 'GET' | 'HEAD' | 'POST' | 'OTHER';
  stage: FailureStage;
  reason?: DpopSecurityFailure['reason'] | 'invalid-config' | 'authentication-failed';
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
  logFailure: (record: ApplauseFailureLog, error?: unknown) => void;
  /** Admits a browser write; the deployment decides which origins it trusts. */
  isAttestedBrowserWrite: (request: Request) => boolean;
  /** The deployment's CDN directives for a shared Cache-Control value. */
  cdnCacheHeaders: ApplauseCdnCacheHeaders;
  monotonicNow: () => number;
  /** `false` suppresses a repeat; otherwise the count suppressed since the last record. */
  allowServiceFailureLog: (record: ApplauseFailureLog) => number | false;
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

type ApplauseRankingSnapshot = ApplauseRankingResponse | ApplauseWeeklySnapshot;

function rankingSnapshotResponse(
  cdnCacheHeaders: ApplauseCdnCacheHeaders,
  snapshot: ApplauseRankingSnapshot,
  body: EncodedApplauseRankingResponse | EncodedApplauseWeeklyResponse,
  responseAt: Date,
  head: boolean,
  environment: ApplauseEnvironment,
  metadataHeaders?: HeadersInit,
): Response {
  const snapshotAtMs = parseCanonicalIsoTimestamp(snapshot.asOf);
  const freshUntilMs = getApplauseRankingSnapshotFreshUntilMs(snapshot);
  const responseAtMs = responseAt.getTime();
  if (snapshotAtMs === null || freshUntilMs === null || !Number.isFinite(responseAtMs)) {
    throw new Error('Invalid applause ranking snapshot cache metadata');
  }
  return applauseSuccessResponse(
    body,
    head,
    getApplauseSuccessCachePolicy(snapshotAtMs, freshUntilMs, responseAtMs),
    getApplauseRankingCacheTag(environment),
    cdnCacheHeaders,
    metadataHeaders,
  );
}

function hasQueryParameters(request: Request): boolean {
  return new URL(request.url).searchParams.size > 0;
}

function logMethod(method: string): ApplauseFailureLog['method'] {
  return method === 'GET' || method === 'HEAD' || method === 'POST' ? method : 'OTHER';
}

function report(
  deps: HandlerDependencies,
  services: ApplauseEnvironmentContext | undefined,
  route: ApplauseRouteName,
  method: string,
  stage: FailureStage,
  errorCode: ApplauseFailureLog['errorCode'],
  reason?: ApplauseFailureLog['reason'],
  error?: unknown,
): void {
  if (errorCode === 'RATE_LIMITED' && deps.random() >= RATE_LIMIT_LOG_SAMPLE_RATE) return;
  const record: ApplauseFailureLog = {
    event: 'applause_api_failure',
    environment: services?.config.environment ?? 'invalid',
    route,
    method: logMethod(method),
    stage,
    errorCode,
    ...(errorCode === 'RATE_LIMITED' ? { sampleRate: RATE_LIMIT_LOG_SAMPLE_RATE } : {}),
    ...(reason ? { reason } : {}),
    ...(error === undefined ? {} : readRuntimeFailureFacts(error)),
    ...readFailurePhase(error),
  };
  if (errorCode !== 'SERVICE_UNAVAILABLE') {
    deps.logFailure(record, error);
    return;
  }
  const suppressedRecords = deps.allowServiceFailureLog(record);
  if (suppressedRecords === false) return;
  deps.logFailure(suppressedRecords === 0 ? record : { ...record, suppressedRecords }, error);
}

function serviceUnavailable(
  deps: HandlerDependencies,
  services: ApplauseEnvironmentContext | undefined,
  route: ApplauseRouteName,
  method: string,
  stage: FailureStage,
  head = false,
  reason?: ApplauseFailureLog['reason'],
  error?: unknown,
): Response {
  report(deps, services, route, method, stage, 'SERVICE_UNAVAILABLE', reason, error);
  return applauseErrorResponse({
    status: 503,
    code: 'SERVICE_UNAVAILABLE',
    retryAfterSeconds: 60,
    head,
  });
}

function getServices<Services extends ApplauseEnvironmentContext>(
  deps: HandlerDependencies,
  open: () => Services,
  route: ApplauseRouteName,
  method: string,
  head: boolean,
): Services | Response {
  try {
    return open();
  } catch (error) {
    return serviceUnavailable(deps, undefined, route, method, 'config', head, undefined, error);
  }
}

export function createApplauseHandlers(overrides: ApplauseHandlerDependencies) {
  const serviceFailureLogs = new BoundedExpiryCache(128);
  // Keys are fixed labels, so this stays as small as the label combinations.
  const suppressedServiceFailures = new Map<string, number>();
  const deps: HandlerDependencies = {
    ...defaultDependencies,
    allowServiceFailureLog(record) {
      const nowMono = (overrides.monotonicNow ?? defaultDependencies.monotonicNow)();
      const key = [record.environment, record.route, record.method, record.stage, record.reason].join(':');
      if (serviceFailureLogs.get(key, nowMono) !== undefined) {
        suppressedServiceFailures.set(key, (suppressedServiceFailures.get(key) ?? 0) + 1);
        return false;
      }
      serviceFailureLogs.set(key, nowMono + 30_000, nowMono);
      const suppressed = suppressedServiceFailures.get(key) ?? 0;
      suppressedServiceFailures.delete(key);
      return suppressed;
    },
    ...overrides,
  };

  async function requireAccount(
    services: ApplauseRuntimeServices,
    route: Extract<ApplauseRouteName, 'quota' | 'write'>,
    request: Request,
    head = false,
  ): Promise<{ ok: true; identifier: string } | { ok: false; response: Response }> {
    try {
      const account = await services.authenticateAccount(request);
      if (!account) {
        return {
          ok: false,
          response: applauseErrorResponse({ status: 401, code: 'UNAUTHORIZED', head }),
        };
      }
      if ('unavailable' in account) {
        return {
          ok: false,
          response: serviceUnavailable(deps, services, route, request.method, account.stage, head, account.reason, account.cause),
        };
      }
      try {
        const admission = await services.admitSiteRequest(account.identifier);
        if (!admission.allowed) {
          report(deps, services, route, request.method, 'auth-rate-limit', 'RATE_LIMITED');
          return {
            ok: false,
            response: applauseErrorResponse({
              status: 429,
              code: 'RATE_LIMITED',
              retryAfterSeconds: admission.retryAfterSeconds,
              head,
            }),
          };
        }
      } catch (error) {
        const reason = error instanceof Error && error.name === 'TimeoutError' ? 'timeout'
          : error instanceof Error && error.name === 'AbortError' ? 'aborted'
          : 'store-unavailable';
        return {
          ok: false,
          response: serviceUnavailable(deps, services, route, request.method, 'auth-rate-limit', head, reason, error),
        };
      }
      return { ok: true, identifier: account.identifier };
    } catch (error) {
      return {
        ok: false,
        response: serviceUnavailable(
          deps, services, route, request.method, 'authentication', head, 'authentication-failed', error,
        ),
      };
    }
  }

  async function weeklyGet(request: Request, head = false): Promise<Response> {
    const route = 'weekly-rankings' as const;
    if (hasQueryParameters(request)) {
      return applauseErrorResponse({ status: 400, code: 'INVALID_REQUEST', head });
    }
    const resolved = getServices(deps, deps.getRankingServices, route, request.method, head);
    if (resolved instanceof Response) return resolved;
    const services = resolved;

    const asOf = deps.now();
    if (!Number.isFinite(asOf.getTime())) {
      return serviceUnavailable(deps, services, route, request.method, 'read-store', head);
    }
    const periods = getBeijingPeriods(asOf);
    try {
      const snapshot = await traceOperation('wiki.applause.read_weekly', () => services.rankingSnapshots.readWeekly(asOf));
      if (snapshot.periods.week !== periods.week) {
        throw new Error('Applause weekly snapshot period mismatch');
      }
      return rankingSnapshotResponse(
        deps.cdnCacheHeaders,
        snapshot,
        encodeApplauseWeeklyResponse(snapshot),
        deps.now(),
        head,
        services.config.environment,
      );
    } catch (error) {
      return serviceUnavailable(deps, services, route, request.method, 'read-store', head, undefined, error);
    }
  }

  async function rankingsGet(request: Request, head = false): Promise<Response> {
    const route = 'rankings' as const;
    if (hasQueryParameters(request)) {
      return applauseErrorResponse({ status: 400, code: 'INVALID_REQUEST', head });
    }
    const resolved = getServices(deps, deps.getRankingServices, route, request.method, head);
    if (resolved instanceof Response) return resolved;
    const services = resolved;

    const asOf = deps.now();
    if (!Number.isFinite(asOf.getTime())) {
      return serviceUnavailable(deps, services, route, request.method, 'read-store', head);
    }
    const periods = getBeijingPeriods(asOf);
    try {
      const snapshot = await traceOperation('wiki.applause.read_rankings', () => services.rankingSnapshots.readFull(asOf));
      if (
        snapshot.periods.day !== periods.day
        || snapshot.periods.week !== periods.week
        || snapshot.periods.month !== periods.month
        || snapshot.periods.year !== periods.year
      ) {
        throw new Error('Applause ranking snapshot period mismatch');
      }
      return rankingSnapshotResponse(
        deps.cdnCacheHeaders,
        snapshot,
        encodeApplauseRankingResponse(snapshot),
        deps.now(),
        head,
        services.config.environment,
      );
    } catch (error) {
      return serviceUnavailable(deps, services, route, request.method, 'read-store', head, undefined, error);
    }
  }

  async function quotaGet(request: Request, head = false): Promise<Response> {
    const route = 'quota' as const;
    const parsedRequest = parseApplauseQuotaRequest(request);
    if (!parsedRequest.ok) {
      return applauseErrorResponse({ status: 400, code: 'INVALID_REQUEST', head });
    }
    const resolved = getServices(deps, deps.getRuntimeServices, route, request.method, head);
    if (resolved instanceof Response) return resolved;
    const services = resolved;
    const account = await requireAccount(services, route, request, head);
    if (!account.ok) return account.response;
    try {
      const quota = await traceOperation('wiki.applause.read_quota', () => services.repository.readQuota(
        account.identifier,
        parsedRequest.characterId,
      ));
      return applauseQuotaResponse(quota, deps.cdnCacheHeaders);
    } catch (error) {
      return serviceUnavailable(deps, services, route, request.method, 'read-store', head, undefined, error);
    }
  }

  async function post(request: Request): Promise<Response> {
    const route = 'write' as const;
    // Browser attestation before body read / Redis: reject cross-origin and
    // header-less scripts without spending parse or Upstash budget.
    if (!deps.isAttestedBrowserWrite(request)) {
      return applauseErrorResponse({ status: 403, code: 'FORBIDDEN' });
    }
    const resolved = getServices(deps, deps.getRuntimeServices, route, request.method, false);
    if (resolved instanceof Response) return resolved;
    const services = resolved;
    const account = await requireAccount(services, route, request);
    if (!account.ok) return account.response;
    const appliedAt = deps.now();
    const parsed = await parseApplausePostRequest(request);
    if (!parsed.ok) {
      return applauseErrorResponse({ status: parsed.status, code: parsed.code });
    }
    if (!Number.isFinite(appliedAt.getTime())) {
      return serviceUnavailable(deps, services, route, request.method, 'write-store');
    }

    const periods = getBeijingPeriods(appliedAt);
    try {
      const result = await traceOperation('wiki.applause.apply', () => services.repository.apply(
        parsed.value.increments, periods, account.identifier,
      ));
      if (result.kind === 'global-rate-limited') {
        const seconds = Math.min(60, Math.max(1, Math.ceil(result.retryAfterMs / 1_000)));
        report(deps, services, route, request.method, 'write-limit', 'SERVICE_UNAVAILABLE');
        return applauseErrorResponse({
          status: 503,
          code: 'SERVICE_UNAVAILABLE',
          retryAfterSeconds: seconds,
        });
      }
      if (result.kind === 'quota-rate-limited') {
        const { resetAfterSeconds } = getApplauseQuotaResponseMetadata(result.quota);
        report(deps, services, route, request.method, 'write-limit', 'RATE_LIMITED');
        return applauseErrorResponse({
          status: 429,
          code: 'RATE_LIMITED',
          retryAfterSeconds: resetAfterSeconds,
          quota: result.quota,
        });
      }
      return applausePostSuccessResponse(
        encodeApplausePostResponse({
          schemaVersion: APPLAUSE_SCHEMA_VERSION,
          appliedAt: appliedAt.toISOString(),
          timezone: 'Asia/Shanghai',
          periods,
          applied: result.applied,
        }),
        result.quota,
      );
    } catch (error) {
      return serviceUnavailable(deps, services, route, request.method, 'write-store', false, undefined, error);
    }
  }

  return { weeklyGet, rankingsGet, quotaGet, post };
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
