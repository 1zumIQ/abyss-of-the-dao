import 'server-only';

import * as Effect from 'effect/Effect';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { WORKSHOP_DATABASE_COLUMNS_PATH, WORKSHOP_OPENING_PRESETS_EMBED_PATH } from '@daoyuan/content/workshop-identity';
import { REGISTRY_DISCOVERY_PATH_V1 } from '@daoyuan/domain/registry/authority';
import type { WorkshopAccessResult } from '@daoyuan/workshop-governance/access/server';
import {
  verifyWorkshopOperatorBearer,
} from '@daoyuan/workshop-governance/identity/server/operator-credential';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { readWorkshopAccess } from './policy';
import {
  createWorkshopProviderCacheHeaders,
} from '#workshop/provider/cache-headers';
import { readWorkshopRuntimeEnvironment } from '@daoyuan/schema/workshop-runtime-environment';
import { setFailureIdHeaders } from '@daoyuan/monitoring/failure-reference';

export const WORKSHOP_ACCESS_GATE_PREPARING_PATH =
  '/workshop/access-gate/preparing';
export const WORKSHOP_ACCESS_GATE_DENIED_PATH =
  '/workshop/access-gate/denied';
export const WORKSHOP_ACCESS_GATE_UNAVAILABLE_PATH =
  '/workshop/access-gate/unavailable';
export const WORKSHOP_EMBED_ACCESS_GATE_UNAUTHENTICATED_PATH =
  '/workshop/embed/access-gate/unauthenticated';
export const WORKSHOP_EMBED_ACCESS_GATE_DENIED_PATH =
  '/workshop/embed/access-gate/denied';
export const WORKSHOP_EMBED_ACCESS_GATE_UNAVAILABLE_PATH =
  '/workshop/embed/access-gate/unavailable';
export const WORKSHOP_AUTH_SESSION_PATH = '/workshop/api/auth/session';
export const WORKSHOP_HEALTHZ_PATH = '/workshop/api/healthz';
export const WORKSHOP_READINESS_ROOT_PATH = '/workshop/api/readyz';
export const WORKSHOP_REGISTRY_PACKAGE_LIST_PATH =
  '/workshop/api/registry/packages';
// The operator adapter authenticates its own Bearer token and never reads
// cookies, so a closed access gate cannot lock the operator out of recovery.
export const WORKSHOP_OPERATOR_ROOT_PATH = '/workshop/api/operator';

const WORKSHOP_MAINTENANCE_PATHS = new Set([
  '/workshop/api/internal/maintenance/consumer-cache',
]);
const WORKSHOP_REGISTRY_KEYS_PATH = '/workshop/api/registry/dymod-keys';
const PUBLIC_REFERENCE_PATHS = new Set([
  '/workshop/authoring-guide.md',
  '/workshop/mvu-fields.md',
]);
const RETRY_AFTER_SECONDS = '60';

// Published projections and the browser-owned configuration shell are public.
// Keep APIs, embed and authoring/review routes behind their existing gates.
const PUBLIC_CONSUMER_PAGE = /^\/workshop(?:\/configurations|\/packages\/[^/]+(?:\/releases\/[^/]+)?|\/publishers\/[^/]+)?\/?$/u;

const ACCESS_GATE_VISIBILITY_HEADERS = Object.freeze({
  'X-Daoyuan-Zone': 'workshop',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
} satisfies Readonly<Record<string, string>>);

const ACCESS_GATE_REJECTION_HEADERS = Object.freeze({
  ...ACCESS_GATE_VISIBILITY_HEADERS,
  ...createWorkshopProviderCacheHeaders('no-store'),
  'Cache-Control': 'private, no-store',
} satisfies Readonly<Record<string, string>>);

export type WorkshopAccessRouteClass =
  | 'outside'
  | 'user'
  | 'gate-display'
  | 'monitoring-machine'
  | 'maintenance-machine'
  | 'operator-machine'
  | 'session-read'
  | 'registry-cors-preflight'
  | 'registry-public-read'
  | 'registry-artifact-consumer'
  | 'registry-preview-consumer'
  | 'consumer-preview-shell'
  | 'public-reference-read';

// Keep the published read boundary exact; artifact and future routes are not public by prefix.
const PUBLIC_REGISTRY_READ_PATH = /^\/workshop\/api\/registry\/(?:downloads\/(?:rankings|counts)|packages(?:\/[^\/]+(?:\/downloads|\/wiki|\/releases(?:\/[^\/]+(?:\/(?:readme(?:\/raw)?|entries|assets|relations))?)?)?)?|publishers\/[^\/]+(?:\/packages)?|targets)\/?$/u;

// The handler owns canonical parameters and Cookie/DPoP authentication. This
// classification only delegates registered reads; it never trusts auth headers.
const REGISTRY_ARTIFACT_READ_PATH = /^\/workshop\/api\/registry\/packages\/[^/]+\/releases\/[^/]+\/artifact$/u;

// These documents contain no projection. Only Production's published APIs are public.
const CONSUMER_ENTRY_PREVIEW_SHELL_PATH = /^\/workshop\/embed\/packages\/[^/]+\/releases\/[^/]+\/entries\/[^/]+\/?$/u;
// The trailing slash matches the Proxy matcher, which skips both spellings.
const CONSUMER_PREVIEW_READ_PATH = /^\/workshop\/api\/registry\/(?:opening-directory|packages\/[^/]+\/releases\/[^/]+\/entries\/[^/]+\/preview)\/?$/u;

function isPathOrDescendant(pathname: string, root: string): boolean {
  return pathname === root || pathname.startsWith(`${root}/`);
}

function isConsumerPreviewShell(pathname: string): boolean {
  return pathname === WORKSHOP_OPENING_PRESETS_EMBED_PATH
    || pathname === `${WORKSHOP_OPENING_PRESETS_EMBED_PATH}/`
    || CONSUMER_ENTRY_PREVIEW_SHELL_PATH.test(pathname);
}

export function classifyWorkshopAccessRequest(
  pathname: string,
  method: string,
): WorkshopAccessRouteClass {
  if (
    pathname === WORKSHOP_ACCESS_GATE_PREPARING_PATH
    || pathname === WORKSHOP_ACCESS_GATE_DENIED_PATH
    || pathname === WORKSHOP_ACCESS_GATE_UNAVAILABLE_PATH
    || pathname === WORKSHOP_EMBED_ACCESS_GATE_UNAUTHENTICATED_PATH
    || pathname === WORKSHOP_EMBED_ACCESS_GATE_DENIED_PATH
    || pathname === WORKSHOP_EMBED_ACCESS_GATE_UNAVAILABLE_PATH
  ) {
    return 'gate-display';
  }
  if (
    pathname === WORKSHOP_HEALTHZ_PATH
    || pathname === WORKSHOP_DATABASE_COLUMNS_PATH
    || isPathOrDescendant(pathname, WORKSHOP_READINESS_ROOT_PATH)
  ) {
    return 'monitoring-machine';
  }
  if (WORKSHOP_MAINTENANCE_PATHS.has(pathname)) {
    return 'maintenance-machine';
  }
  if (isPathOrDescendant(pathname, WORKSHOP_OPERATOR_ROOT_PATH)) {
    return 'operator-machine';
  }
  if (pathname === WORKSHOP_AUTH_SESSION_PATH && method === 'GET') {
    return 'session-read';
  }
  if (pathname === WORKSHOP_REGISTRY_KEYS_PATH && method === 'OPTIONS') {
    return 'registry-cors-preflight';
  }
  if (
    (
      PUBLIC_REGISTRY_READ_PATH.test(pathname)
      || pathname === REGISTRY_DISCOVERY_PATH_V1
    )
    && (method === 'GET' || method === 'HEAD')
  ) {
    return 'registry-public-read';
  }
  if (method === 'GET' || method === 'HEAD') {
    if (isConsumerPreviewShell(pathname)) return 'consumer-preview-shell';
    if (CONSUMER_PREVIEW_READ_PATH.test(pathname)) return 'registry-preview-consumer';
  }
  if ((method === 'GET' || method === 'HEAD') && REGISTRY_ARTIFACT_READ_PATH.test(pathname)) {
    return 'registry-artifact-consumer';
  }
  if ((method === 'GET' || method === 'HEAD') && PUBLIC_REFERENCE_PATHS.has(pathname)) {
    return 'public-reference-read';
  }
  if (
    isPathOrDescendant(pathname, '/workshop')
    || pathname === REGISTRY_DISCOVERY_PATH_V1
  ) {
    return 'user';
  }
  return 'outside';
}

type WorkshopAccessProxyDependencies = Readonly<{
  readAccess: typeof readWorkshopAccess;
  environment?: Readonly<Record<string, string | undefined>>;
}>;

function setHeaders(
  response: NextResponse,
  headers: Readonly<Record<string, string>>,
): NextResponse {
  for (const [name, value] of Object.entries(headers)) {
    response.headers.set(name, value);
  }
  return response;
}

function isUserApi(pathname: string): boolean {
  return isPathOrDescendant(pathname, '/workshop/api')
    || pathname === REGISTRY_DISCOVERY_PATH_V1;
}

function assertNever(_value: never): never {
  throw new Error('Unhandled Workshop access state');
}

export function isRscTransportRequest(request: Pick<NextRequest, 'headers'>): boolean {
  // Next-compatible middleware removes internal Flight headers before Proxy;
  // the negotiated response media type remains visible in current vinext.
  return request.headers.get('Accept')
    ?.split(',')
    .some((value) => value.trim().split(';', 1)[0]?.toLowerCase() === 'text/x-component')
    === true;
}

function rejectedApiResponse(
  result: Exclude<WorkshopAccessResult, { kind: 'allowed' }>,
): NextResponse {
  let status: 401 | 403 | 503;
  let code: string;
  let message: string;
  switch (result.kind) {
    case 'unauthenticated':
      status = 401;
      code = 'AUTHENTICATION_REQUIRED';
      message = 'Sign in to continue to Workshop.';
      break;
    case 'denied':
      status = 403;
      code = 'WORKSHOP_ACCESS_DENIED';
      message = 'Workshop access is currently paused for this request. Try again later.';
      break;
    case 'unavailable':
      status = 503;
      code = 'WORKSHOP_ACCESS_UNAVAILABLE';
      message = 'Workshop access could not be checked. Try again later.';
      break;
    default:
      return assertNever(result);
  }
  const response = setHeaders(
    NextResponse.json({ schemaVersion: 1, data: { code, message } }, { status }),
    ACCESS_GATE_REJECTION_HEADERS,
  );
  if (status === 503) response.headers.set('Retry-After', RETRY_AFTER_SECONDS);
  return withAccessFailureId(response, result);
}

/** An unavailable access check carries the ID of the record its policy wrote. */
function withAccessFailureId(
  response: NextResponse,
  result: Exclude<WorkshopAccessResult, { kind: 'allowed' }>,
): NextResponse {
  if (result.kind === 'unavailable' && result.failureId !== undefined) {
    setFailureIdHeaders(response.headers, result.failureId, { legacyWorkshop: true });
  }
  return response;
}

function rejectedPageResponse(
  request: NextRequest,
  result: Exclude<WorkshopAccessResult, { kind: 'allowed' }>,
): NextResponse {
  const destination = request.nextUrl.clone();
  const embedded = isPathOrDescendant(
    request.nextUrl.pathname,
    '/workshop/embed',
  );
  const returnTo = `${request.nextUrl.pathname}${request.nextUrl.search}`;
  switch (result.kind) {
    case 'denied':
      destination.pathname = embedded
        ? WORKSHOP_EMBED_ACCESS_GATE_DENIED_PATH
        : WORKSHOP_ACCESS_GATE_DENIED_PATH;
      break;
    case 'unauthenticated':
      destination.pathname = embedded
        ? WORKSHOP_EMBED_ACCESS_GATE_UNAUTHENTICATED_PATH
        : WORKSHOP_ACCESS_GATE_PREPARING_PATH;
      break;
    case 'unavailable':
      destination.pathname = embedded
        ? WORKSHOP_EMBED_ACCESS_GATE_UNAVAILABLE_PATH
        : WORKSHOP_ACCESS_GATE_UNAVAILABLE_PATH;
      break;
    default:
      return assertNever(result);
  }
  destination.search = '';
  destination.searchParams.set('returnTo', returnTo);
  destination.hash = '';
  const status = result.kind === 'unavailable' ? 503 : result.kind === 'denied' ? 403 : 401;
  const response = setHeaders(
    NextResponse.rewrite(destination, {
      // Current vinext treats a non-2xx Flight response as an invalid payload
      // and hard-navigates. The full document and APIs retain their real status.
      status: isRscTransportRequest(request) ? 200 : status,
    }),
    ACCESS_GATE_REJECTION_HEADERS,
  );
  if (status === 503) response.headers.set('Retry-After', RETRY_AFTER_SECONDS);
  return withAccessFailureId(response, result);
}

function disabledZoneResponse(): NextResponse {
  return setHeaders(
    new NextResponse(null, { status: 404 }),
    ACCESS_GATE_REJECTION_HEADERS,
  );
}

export function createWorkshopAccessProxy(
  dependencies: WorkshopAccessProxyDependencies = {
    readAccess: readWorkshopAccess,
  },
) {
  return function workshopAccessProxy(
    request: NextRequest,
  ): Promise<NextResponse> {
    return runPromise(Effect.gen(function* () {
      const routeClass = classifyWorkshopAccessRequest(
        request.nextUrl.pathname,
        request.method,
      );
      if (routeClass === 'outside') return NextResponse.next();
      const environment = dependencies.environment ?? process.env;
      if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
        return disabledZoneResponse();
      }
      if (routeClass === 'consumer-preview-shell') return setHeaders(NextResponse.next(), {
        'X-Daoyuan-Zone': 'workshop',
        'X-Robots-Tag': 'noindex, nofollow, noarchive',
      });
      const databaseConsumer = routeClass === 'registry-artifact-consumer'
        || (routeClass === 'monitoring-machine'
          && isPathOrDescendant(request.nextUrl.pathname, WORKSHOP_READINESS_ROOT_PATH));
      let checkDatabaseAdmission = databaseConsumer;
      if (databaseConsumer) {
        try {
          checkDatabaseAdmission = readWorkshopRuntimeEnvironment(environment) === 'production';
        // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- The owning policy reports an invalid environment and fails closed; this gate keeps the admission check on.
        } catch {}
      }
      if (routeClass !== 'user' && !checkDatabaseAdmission) return NextResponse.next();
      // The verified operator token is admitted like the operator adapter; the
      // route handlers still authorize its configured Profile. Any other Bearer
      // value keeps the ordinary session admission.
      if (
        routeClass === 'user'
        && verifyWorkshopOperatorBearer(request, environment).kind === 'verified'
      ) {
        return NextResponse.next();
      }

      if ((request.method === 'GET' || request.method === 'HEAD')
        && PUBLIC_CONSUMER_PAGE.test(request.nextUrl.pathname)) {
        return NextResponse.next();
      }

      const access = yield* portStep(() => dependencies.readAccess(request, environment, {
        // Artifact and readiness handlers retain their own credential
        // verification. Flag admission never replaces those owners.
        allowAnonymous: checkDatabaseAdmission,
      }));
      switch (access.kind) {
        case 'allowed':
          // Only gate-owned responses set cache policy here. A CDN veto on
          // pass-through also replaces the route's browser policy in vinext.
          return access.source === 'access-flag'
            ? setHeaders(NextResponse.next(), ACCESS_GATE_VISIBILITY_HEADERS)
            : NextResponse.next();
        case 'unauthenticated':
        case 'denied':
        case 'unavailable':
          return isUserApi(request.nextUrl.pathname)
            ? rejectedApiResponse(access)
            : rejectedPageResponse(request, access);
        default:
          return assertNever(access);
      }
    }));
  };
}
