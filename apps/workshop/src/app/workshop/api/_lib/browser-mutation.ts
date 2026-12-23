import 'server-only';

import { resolveRuntimeEnvironment } from '@daoyuan/schema/runtime-environment';
import {
  verifyWorkshopOperatorBearer,
} from '@daoyuan/workshop-governance/identity/server/operator-credential';
import { reportWorkshopHttpFailure } from '@daoyuan/workshop-observability/failure';
import type { WorkshopFailureSubsystem } from '@daoyuan/workshop-observability/failure/contract';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import {
  resolveWorkshopPublicSiteOrigin,
} from '@daoyuan/schema/workshop-runtime-environment';
import { evaluateBrowserWriteOrigin } from '@daoyuan/http/browser-write';

type WorkshopBrowserMutationGuardResult =
  | Readonly<{ ok: true }>
  | Readonly<{
    ok: false;
    reason: 'CONFIGURATION_INVALID' | 'ORIGIN_FORBIDDEN' | 'FETCH_SITE_FORBIDDEN';
  }>;

/** Report the fixed configuration failure without exposing origin or session values. */
function reportWorkshopBrowserMutationConfigurationFailure(
  request: Request,
  response: Response,
  subsystem: WorkshopFailureSubsystem,
  operation: string,
): Response {
  return reportWorkshopHttpFailure(
    reportWorkshopFailure,
    new Error('Workshop browser mutation configuration is invalid'),
    subsystem,
    operation,
    {
      response,
      status: response.status,
      code: 'SERVICE_UNAVAILABLE',
      errorProjection: {
        kind: 'WorkshopBrowserMutationConfigurationError',
        code: 'WORKSHOP_BROWSER_MUTATION_CONFIGURATION_INVALID',
        phase: 'mutation_boundary',
        classification: 'configuration',
      },
    },
    request,
  );
}

const WORKSHOP_DEVELOPMENT_BASE_PORT = 3001;
const MAXIMUM_TCP_PORT = 65_535;

/**
 * Derive the Workshop direct origins from the active development port offset.
 * A malformed offset fails closed rather than falling back to the base port.
 */
function workshopDevelopmentDirectOrigins(
  environment: Readonly<Record<string, string | undefined>>,
): ReadonlySet<string> {
  const raw = environment.DAOYUAN_DEV_PORT_OFFSET;
  const offset = raw === undefined || raw === '' ? 0 : Number(raw);
  if (
    !Number.isInteger(offset)
    || offset < 0
    || offset > MAXIMUM_TCP_PORT - WORKSHOP_DEVELOPMENT_BASE_PORT
  ) {
    return new Set();
  }
  const port = WORKSHOP_DEVELOPMENT_BASE_PORT + offset;
  return new Set([
    `http://127.0.0.1:${port}`,
    `http://localhost:${port}`,
  ]);
}

function isAllowedWorkshopDirectOrigin(
  request: Request,
  environment: Readonly<Record<string, string | undefined>>,
  requestOrigin: string,
): boolean {
  const runtime = resolveRuntimeEnvironment(environment);
  if (runtime.invalidVariables.length > 0 || runtime.environment === null) return false;

  if (runtime.environment === 'development') {
    return workshopDevelopmentDirectOrigins(environment).has(requestOrigin);
  }
  if (runtime.environment !== 'preview') return false;

  const url = new URL(request.url);
  return url.protocol === 'https:'
    && url.username === ''
    && url.password === '';
}

/**
 * Fail-closed CSRF boundary for browser mutations authenticated by the primary
 * Workshop session cookie. This check must run before body parsing or identity
 * and persistence composition. External callbacks and internal maintenance
 * routes use their own authentication and intentionally do not call it.
 * A cookieless request carrying the verified operator Bearer token is not a
 * browser mutation: a browser cannot attach that header cross-site on its own.
 */
export function evaluateWorkshopBrowserMutation(
  request: Request,
  environment: Readonly<Record<string, string | undefined>>,
): WorkshopBrowserMutationGuardResult {
  if (
    !request.headers.has('cookie')
    && verifyWorkshopOperatorBearer(request, environment).kind === 'verified'
  ) {
    return { ok: true };
  }
  const expectedOrigin = resolveWorkshopPublicSiteOrigin(environment);
  if (!expectedOrigin) {
    return { ok: false, reason: 'CONFIGURATION_INVALID' };
  }

  const attestation = evaluateBrowserWriteOrigin(request, () => {
    const requestOrigin = new URL(request.url).origin;
    return new Set(isAllowedWorkshopDirectOrigin(request, environment, requestOrigin)
      ? [expectedOrigin, requestOrigin]
      : [expectedOrigin]);
  });
  if (attestation.ok) return attestation;
  return { ok: false, reason: attestation.reason === 'sec-fetch-site' ? 'FETCH_SITE_FORBIDDEN' : 'ORIGIN_FORBIDDEN' };
}

type WorkshopBrowserMutationRejectionCode = 'SERVICE_UNAVAILABLE' | 'FORBIDDEN';

/**
 * Applies the browser mutation boundary for one operation and returns null
 * when the request may proceed. Otherwise it returns the caller's envelope:
 * a cross-site request is forbidden, while invalid origin configuration is
 * unavailable and reported because no browser mutation can succeed until fixed.
 */
export function rejectWorkshopBrowserMutation(
  request: Request,
  environment: Readonly<Record<string, string | undefined>>,
  subsystem: WorkshopFailureSubsystem,
  operation: string,
  errorResponse: (code: WorkshopBrowserMutationRejectionCode) => Response,
): Response | null {
  const result = evaluateWorkshopBrowserMutation(request, environment);
  if (result.ok) return null;
  if (result.reason !== 'CONFIGURATION_INVALID') return errorResponse('FORBIDDEN');
  return reportWorkshopBrowserMutationConfigurationFailure(
    request,
    errorResponse('SERVICE_UNAVAILABLE'),
    subsystem,
    operation,
  );
}

/**
 * The same boundary for administration, which answers a refused origin as if
 * the endpoint did not exist.
 */
export function rejectHiddenWorkshopBrowserMutation(
  request: Request,
  environment: Readonly<Record<string, string | undefined>>,
  subsystem: WorkshopFailureSubsystem,
  operation: string,
  errorResponse: (code: 'SERVICE_UNAVAILABLE' | 'NOT_FOUND') => Response,
): Response | null {
  return rejectWorkshopBrowserMutation(request, environment, subsystem, operation, (code) => (
    errorResponse(code === 'FORBIDDEN' ? 'NOT_FOUND' : code)
  ));
}
