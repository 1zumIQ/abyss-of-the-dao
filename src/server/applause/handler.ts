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

type ApplauseRouteName = 'bulk' | 'single';
type FailureStage =
  | 'config'
  | 'read-store'
  | 'write-limit'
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

export function createApplauseHandlers(overrides: Partial<HandlerDependencies> = {}) {
  const deps: HandlerDependencies = { ...defaultDependencies, ...overrides };

  async function bulkGet(request: Request, head = false): Promise<Response> {
    const route = 'bulk' as const;
    if (hasQueryParameters(request)) {
      return applauseErrorResponse({ status: 400, code: 'INVALID_REQUEST', head });
    }
    const resolved = getServices(deps, route, request.method, head);
    if (resolved instanceof Response) return resolved;
    const services = resolved;

    const asOf = deps.now();
    if (!Number.isFinite(asOf.getTime())) {
      return serviceUnavailable(deps, services, route, request.method, 'read-store', head);
    }
    const periods = getBeijingPeriods(asOf);
    try {
      const weeks = await services.repository.readWeeks(
        ACTIVE_APPLAUSE_CHARACTERS.map((character) => character.characterId),
        periods.week,
      );
      return applauseSuccessResponse({
        schemaVersion: APPLAUSE_SCHEMA_VERSION,
        asOf: asOf.toISOString(),
        timezone: 'Asia/Shanghai',
        periods: { week: periods.week },
        characters: ACTIVE_APPLAUSE_CHARACTERS.map((character) => ({
          characterId: character.characterId,
          name: character.name,
          week: weeks.get(character.characterId) ?? 0,
        })),
      }, head);
    } catch {
      return serviceUnavailable(deps, services, route, request.method, 'read-store', head);
    }
  }

  async function singleGet(request: Request, name: string, head = false): Promise<Response> {
    const route = 'single' as const;
    if (hasQueryParameters(request)) {
      return applauseErrorResponse({ status: 400, code: 'INVALID_REQUEST', head });
    }
    const character = getActiveApplauseCharacterByName(name);
    if (!character) {
      return applauseErrorResponse({ status: 404, code: 'NOT_FOUND', head });
    }
    const resolved = getServices(deps, route, request.method, head);
    if (resolved instanceof Response) return resolved;
    const services = resolved;

    const asOf = deps.now();
    if (!Number.isFinite(asOf.getTime())) {
      return serviceUnavailable(deps, services, route, request.method, 'read-store', head);
    }
    const periods = getBeijingPeriods(asOf);
    try {
      const counts = await services.repository.readCharacter(character.characterId, periods);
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
    const parsed = await parseApplausePostRequest(request);
    if (!parsed.ok) {
      return applauseErrorResponse({ status: parsed.status, code: parsed.code });
    }
    const resolved = getServices(deps, route, request.method, false);
    if (resolved instanceof Response) return resolved;
    const services = resolved;
    if (!Number.isFinite(appliedAt.getTime())) {
      return serviceUnavailable(deps, services, route, request.method, 'write-store');
    }

    const source = services.identifySource(request.headers.get('x-vercel-forwarded-for'));
    const periods = getBeijingPeriods(appliedAt);
    try {
      const result = await services.repository.apply(parsed.value.increments, periods, {
        sourceIdentifier: source.identifier,
        sourceUnknown: source.unknown,
        nowMs: appliedAt.getTime(),
      });
      if (result.kind === 'global-rate-limited') {
        return serviceUnavailable(deps, services, route, request.method, 'write-limit');
      }
      if (result.kind === 'source-rate-limited') {
        const seconds = retryAfterSeconds(result.resetAt, appliedAt.getTime());
        report(deps, services, route, request.method, 'write-limit', 'RATE_LIMITED');
        return applauseErrorResponse({
          status: 429,
          code: 'RATE_LIMITED',
          retryAfterSeconds: seconds,
        });
      }
      return applausePostSuccessResponse({
        schemaVersion: APPLAUSE_SCHEMA_VERSION,
        appliedAt: appliedAt.toISOString(),
        timezone: 'Asia/Shanghai',
        periods,
        applied: result.applied,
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
