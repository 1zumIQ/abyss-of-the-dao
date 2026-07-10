import 'server-only';

import { APPLAUSE_SCHEMA_VERSION, type ApplauseErrorCode } from '../../applause/contracts';
import { getBeijingPeriods } from '../../applause/periods';
import {
  ACTIVE_APPLAUSE_CHARACTERS,
  getActiveApplauseCharacterByName,
} from '../../applause/registry';
import { ApplauseConfigError, type ApplauseEnvironment } from './config';
import { parseApplausePostRequest } from './request';
import {
  applauseErrorResponse,
  applausePostSuccessResponse,
  applauseSuccessResponse,
} from './response';
import { getApplauseRuntimeServices, type ApplauseRuntimeServices } from './runtime';
import type { ApplauseLimitDecision } from './rate-limit';

type ApplauseRouteName = 'bulk' | 'single';
type FailureStage =
  | 'config'
  | 'source-read-limit'
  | 'global-read-limit'
  | 'read-store'
  | 'source-write-limit'
  | 'global-write-limit'
  | 'source-delta-limit'
  | 'global-delta-limit'
  | 'write-store';

export type ApplauseFailureLog = {
  event: 'applause_api_failure';
  environment: ApplauseEnvironment | 'invalid';
  route: ApplauseRouteName;
  method: string;
  stage: FailureStage;
  errorCode: Extract<ApplauseErrorCode, 'RATE_LIMITED' | 'SERVICE_UNAVAILABLE'>;
};

type HandlerDependencies = {
  getRuntimeServices: () => ApplauseRuntimeServices;
  now: () => Date;
  random: () => number;
  logFailure: (record: ApplauseFailureLog) => void;
};

const defaultDependencies: HandlerDependencies = {
  getRuntimeServices: getApplauseRuntimeServices,
  now: () => new Date(),
  random: Math.random,
  logFailure: (record) => console.error(JSON.stringify(record)),
};

function retryAfterSeconds(resetAt: number, nowMs: number): number {
  return Math.min(86400, Math.max(1, Math.ceil((resetAt - nowMs) / 1000)));
}

function hasQueryParameters(request: Request): boolean {
  return new URL(request.url).searchParams.size > 0;
}

function environmentFor(services: ApplauseRuntimeServices | undefined): ApplauseEnvironment | 'invalid' {
  return services?.config.environment ?? 'invalid';
}

function report(
  deps: HandlerDependencies,
  services: ApplauseRuntimeServices | undefined,
  route: ApplauseRouteName,
  method: string,
  stage: FailureStage,
  errorCode: ApplauseFailureLog['errorCode'],
): void {
  if (errorCode === 'RATE_LIMITED' && deps.random() >= 0.01) return;
  deps.logFailure({
    event: 'applause_api_failure',
    environment: environmentFor(services),
    route,
    method,
    stage,
    errorCode,
  });
}

function serviceUnavailable(
  deps: HandlerDependencies,
  services: ApplauseRuntimeServices | undefined,
  route: ApplauseRouteName,
  method: string,
  stage: FailureStage,
  head = false,
): Response {
  report(deps, services, route, method, stage, 'SERVICE_UNAVAILABLE');
  return applauseErrorResponse({
    status: 503,
    code: 'SERVICE_UNAVAILABLE',
    retryAfterSeconds: 60,
    head,
  });
}

function sourceLimitResponse(
  decision: ApplauseLimitDecision,
  deps: HandlerDependencies,
  services: ApplauseRuntimeServices,
  route: ApplauseRouteName,
  method: string,
  stage: FailureStage,
  head = false,
): Response | null {
  if (decision.kind === 'allowed') return null;
  if (decision.kind === 'unavailable') {
    return serviceUnavailable(deps, services, route, method, stage, head);
  }
  const seconds = retryAfterSeconds(decision.resetAt, deps.now().getTime());
  report(deps, services, route, method, stage, 'RATE_LIMITED');
  return applauseErrorResponse({
    status: 429,
    code: 'RATE_LIMITED',
    retryAfterSeconds: seconds,
    head,
  });
}

function globalLimitResponse(
  decision: ApplauseLimitDecision,
  deps: HandlerDependencies,
  services: ApplauseRuntimeServices,
  route: ApplauseRouteName,
  method: string,
  stage: FailureStage,
  head = false,
): Response | null {
  return decision.kind === 'allowed'
    ? null
    : serviceUnavailable(deps, services, route, method, stage, head);
}

function getServices(
  deps: HandlerDependencies,
  route: ApplauseRouteName,
  method: string,
  head: boolean,
): ApplauseRuntimeServices | Response {
  try {
    return deps.getRuntimeServices();
  } catch (error) {
    if (!(error instanceof ApplauseConfigError)) {
      // Configuration and constructor failures intentionally share the same public result.
    }
    return serviceUnavailable(deps, undefined, route, method, 'config', head);
  }
}

async function applyReadLimits(
  request: Request,
  services: ApplauseRuntimeServices,
  deps: HandlerDependencies,
  route: ApplauseRouteName,
  head: boolean,
): Promise<Response | null> {
  const source = services.identifySource(request.headers.get('x-vercel-forwarded-for'));
  const sourceDecision = await services.rateLimiters.sourceRead(source.identifier, source.unknown)
    .catch(() => ({ kind: 'unavailable' }) as const);
  const sourceResponse = sourceLimitResponse(
    sourceDecision,
    deps,
    services,
    route,
    request.method,
    'source-read-limit',
    head,
  );
  if (sourceResponse) return sourceResponse;

  const globalDecision = await services.rateLimiters.globalRead()
    .catch(() => ({ kind: 'unavailable' }) as const);
  return globalLimitResponse(
    globalDecision,
    deps,
    services,
    route,
    request.method,
    'global-read-limit',
    head,
  );
}

export function createApplauseHandlers(overrides: Partial<HandlerDependencies> = {}) {
  const deps: HandlerDependencies = { ...defaultDependencies, ...overrides };

  async function bulkGet(request: Request, head = false): Promise<Response> {
    const route = 'bulk' as const;
    const resolved = getServices(deps, route, request.method, head);
    if (resolved instanceof Response) return resolved;
    const services = resolved;
    const limited = await applyReadLimits(request, services, deps, route, head);
    if (limited) return limited;
    if (hasQueryParameters(request)) {
      return applauseErrorResponse({ status: 400, code: 'INVALID_REQUEST', head });
    }

    const asOf = deps.now();
    if (!Number.isFinite(asOf.getTime())) {
      return serviceUnavailable(deps, services, route, request.method, 'read-store', head);
    }
    try {
      const totals = await services.countStore.readTotals(
        ACTIVE_APPLAUSE_CHARACTERS.map((character) => character.characterId),
      );
      return applauseSuccessResponse({
        schemaVersion: APPLAUSE_SCHEMA_VERSION,
        asOf: asOf.toISOString(),
        characters: ACTIVE_APPLAUSE_CHARACTERS.map((character) => ({
          characterId: character.characterId,
          name: character.name,
          total: totals.get(character.characterId) ?? 0,
        })),
      }, head);
    } catch {
      return serviceUnavailable(deps, services, route, request.method, 'read-store', head);
    }
  }

  async function singleGet(request: Request, name: string, head = false): Promise<Response> {
    const route = 'single' as const;
    const resolved = getServices(deps, route, request.method, head);
    if (resolved instanceof Response) return resolved;
    const services = resolved;
    const limited = await applyReadLimits(request, services, deps, route, head);
    if (limited) return limited;
    if (hasQueryParameters(request)) {
      return applauseErrorResponse({ status: 400, code: 'INVALID_REQUEST', head });
    }
    const character = getActiveApplauseCharacterByName(name);
    if (!character) {
      return applauseErrorResponse({ status: 404, code: 'NOT_FOUND', head });
    }

    const asOf = deps.now();
    if (!Number.isFinite(asOf.getTime())) {
      return serviceUnavailable(deps, services, route, request.method, 'read-store', head);
    }
    const periods = getBeijingPeriods(asOf);
    try {
      const counts = await services.countStore.readCharacter(character.characterId, periods);
      return applauseSuccessResponse({
        schemaVersion: APPLAUSE_SCHEMA_VERSION,
        asOf: asOf.toISOString(),
        timezone: 'Asia/Shanghai',
        periods,
        counts,
        characterId: character.characterId,
        name: character.name,
      }, head);
    } catch {
      return serviceUnavailable(deps, services, route, request.method, 'read-store', head);
    }
  }

  async function post(request: Request): Promise<Response> {
    const route = 'bulk' as const;
    const appliedAt = deps.now();
    const resolved = getServices(deps, route, request.method, false);
    if (resolved instanceof Response) return resolved;
    const services = resolved;
    if (!Number.isFinite(appliedAt.getTime())) {
      return serviceUnavailable(deps, services, route, request.method, 'write-store');
    }
    const source = services.identifySource(request.headers.get('x-vercel-forwarded-for'));

    const sourceRequestDecision = await services.rateLimiters.sourceWrite(source.identifier, source.unknown)
      .catch(() => ({ kind: 'unavailable' }) as const);
    const sourceRequestResponse = sourceLimitResponse(
      sourceRequestDecision,
      deps,
      services,
      route,
      request.method,
      'source-write-limit',
    );
    if (sourceRequestResponse) return sourceRequestResponse;

    const globalRequestDecision = await services.rateLimiters.globalWrite()
      .catch(() => ({ kind: 'unavailable' }) as const);
    const globalRequestResponse = globalLimitResponse(
      globalRequestDecision,
      deps,
      services,
      route,
      request.method,
      'global-write-limit',
    );
    if (globalRequestResponse) return globalRequestResponse;

    const parsed = await parseApplausePostRequest(request);
    if (!parsed.ok) {
      return applauseErrorResponse({ status: parsed.status, code: parsed.code });
    }

    const sourceDeltaResults = await Promise.allSettled([
      services.rateLimiters.sourceDelta10s(source.identifier, source.unknown, parsed.totalDelta),
      services.rateLimiters.sourceDelta10m(source.identifier, source.unknown, parsed.totalDelta),
      services.rateLimiters.sourceDelta24h(source.identifier, source.unknown, parsed.totalDelta),
    ]);
    if (sourceDeltaResults.some((result) => (
      result.status === 'rejected' || result.value.kind === 'unavailable'
    ))) {
      return serviceUnavailable(deps, services, route, request.method, 'source-delta-limit');
    }
    const deniedSourceDelta = sourceDeltaResults
      .flatMap((result) => result.status === 'fulfilled' && result.value.kind === 'denied' ? [result.value] : []);
    if (deniedSourceDelta.length > 0) {
      const resetAt = Math.max(...deniedSourceDelta.map((decision) => decision.resetAt));
      const seconds = retryAfterSeconds(resetAt, deps.now().getTime());
      report(deps, services, route, request.method, 'source-delta-limit', 'RATE_LIMITED');
      return applauseErrorResponse({
        status: 429,
        code: 'RATE_LIMITED',
        retryAfterSeconds: seconds,
      });
    }

    const globalDeltaDecision = await services.rateLimiters.globalDelta1m(parsed.totalDelta)
      .catch(() => ({ kind: 'unavailable' }) as const);
    const globalDeltaResponse = globalLimitResponse(
      globalDeltaDecision,
      deps,
      services,
      route,
      request.method,
      'global-delta-limit',
    );
    if (globalDeltaResponse) return globalDeltaResponse;

    const periods = getBeijingPeriods(appliedAt);
    try {
      const applied = await services.countStore.apply(parsed.value.increments, periods);
      return applausePostSuccessResponse({
        schemaVersion: APPLAUSE_SCHEMA_VERSION,
        appliedAt: appliedAt.toISOString(),
        timezone: 'Asia/Shanghai',
        periods,
        applied,
      });
    } catch {
      return serviceUnavailable(deps, services, route, request.method, 'write-store');
    }
  }

  return { bulkGet, singleGet, post };
}

export const applauseHandlers = createApplauseHandlers();

export function applauseMethodNotAllowed(
  route: ApplauseRouteName,
  method: string,
): Response {
  return applauseErrorResponse({
    status: 405,
    code: 'METHOD_NOT_ALLOWED',
    allow: route === 'bulk' ? 'GET, HEAD, POST' : 'GET, HEAD',
    head: method === 'HEAD',
  });
}

