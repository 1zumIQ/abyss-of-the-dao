import 'server-only';

import { createHash, timingSafeEqual } from 'node:crypto';

import { resolveRuntimeEnvironment } from '@daoyuan/schema/runtime-environment';
import { z } from 'zod';

export const PRODUCTION_READINESS_SECRET_VARIABLE =
  'DAOYUAN_PRODUCTION_READINESS_SECRET' as const;

export type MonitoringEnvironment =
  Readonly<Record<string, string | undefined>>;

export type MonitoringZone = 'wiki' | 'workshop';

export type MonitoringRouteOptions = Readonly<{
  component: string;
  zone: MonitoringZone;
  /**
   * Delivery-specific CDN directives for a `no-store` response, produced by
   * the consuming app's cache-header provider. Shared response headers win.
   */
  cdnHeaders: Readonly<Record<string, string>>;
  environment?: () => MonitoringEnvironment;
  isEnabled?: (environment: MonitoringEnvironment) => boolean;
}>;

export type ProductionReadinessRouteOptions = MonitoringRouteOptions & Readonly<{
  probe: (environment: MonitoringEnvironment) => Promise<void>;
  onProbeFailure?: (error: unknown, request: Request) => void;
}>;

const componentSchema = z.string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u);
const zoneSchema = z.enum(['wiki', 'workshop']);
const productionReadinessSecretSchema = z.base64url().max(256).superRefine(
  (value, context) => {
    const decoded = Buffer.from(value, 'base64url');
    if (
      decoded.byteLength !== 32
      || decoded.toString('base64url') !== value
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Expected a canonical Base64URL encoding of 32 random bytes',
      });
    }
  },
);

const RETRY_AFTER_SECONDS = '5';

type ResolvedMonitoringRouteOptions = Readonly<{
  component: string;
  zone: MonitoringZone;
  cdnHeaders: Readonly<Record<string, string>>;
  environment: () => MonitoringEnvironment;
  isEnabled: (environment: MonitoringEnvironment) => boolean;
}>;

function resolveOptions(
  options: MonitoringRouteOptions,
): ResolvedMonitoringRouteOptions {
  return Object.freeze({
    component: componentSchema.parse(options.component),
    zone: zoneSchema.parse(options.zone),
    cdnHeaders: Object.freeze({ ...options.cdnHeaders }),
    environment: options.environment ?? (() => process.env),
    isEnabled: options.isEnabled ?? (() => true),
  });
}

function responseHeaders(
  options: Pick<ResolvedMonitoringRouteOptions, 'cdnHeaders' | 'component' | 'zone'>,
): Headers {
  const headers = new Headers(options.cdnHeaders);
  for (const [name, value] of Object.entries({
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Daoyuan-Monitor-Component': options.component,
    'X-Daoyuan-Zone': options.zone,
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
  })) headers.set(name, value);
  return headers;
}

function emptyResponse(
  status: number,
  options: Pick<ResolvedMonitoringRouteOptions, 'cdnHeaders' | 'component' | 'zone'>,
): Response {
  return new Response(null, {
    status,
    headers: responseHeaders(options),
  });
}

function digestSecret(secret: string): Buffer {
  return createHash('sha256').update(secret, 'utf8').digest();
}

function hasValidBearerSecret(
  request: Request,
  expectedSecret: string,
): boolean {
  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) return false;
  const candidate = authorization.slice('Bearer '.length);
  if (
    candidate.length > 256
    || !productionReadinessSecretSchema.safeParse(candidate).success
  ) {
    return false;
  }
  return timingSafeEqual(
    digestSecret(candidate),
    digestSecret(expectedSecret),
  );
}

function hasCanonicalRequestShape(request: Request): boolean {
  try {
    const url = new URL(request.url);
    return request.method === 'GET'
      && url.search === ''
      && url.hash === ''
      && request.body === null
      && !request.headers.has('content-length')
      && !request.headers.has('transfer-encoding');
  } catch {
    return false;
  }
}

function readEnabledEnvironment(
  options: ResolvedMonitoringRouteOptions,
): MonitoringEnvironment | null {
  try {
    const environment = options.environment();
    return options.isEnabled(environment) ? environment : null;
  } catch {
    return null;
  }
}

export function createHealthzHandler(
  rawOptions: MonitoringRouteOptions,
): () => Response {
  const options = resolveOptions(rawOptions);
  return function healthz(): Response {
    if (readEnabledEnvironment(options) === null) {
      return emptyResponse(404, options);
    }
    return emptyResponse(204, options);
  };
}

export function createProductionReadinessHandler(
  rawOptions: ProductionReadinessRouteOptions,
): (request: Request) => Promise<Response> {
  const options = resolveOptions(rawOptions);

  return async function readiness(request: Request): Promise<Response> {
    const environment = readEnabledEnvironment(options);
    const secret = environment
      && resolveRuntimeEnvironment(environment).environment === 'production'
      ? productionReadinessSecretSchema.safeParse(
        environment[PRODUCTION_READINESS_SECRET_VARIABLE],
      )
      : null;
    if (!environment || !secret?.success) {
      return emptyResponse(404, options);
    }
    if (!hasValidBearerSecret(request, secret.data)) {
      return emptyResponse(401, options);
    }
    if (!hasCanonicalRequestShape(request)) {
      return emptyResponse(400, options);
    }

    try {
      await rawOptions.probe(environment);
      return emptyResponse(204, options);
    } catch (error) {
      try {
        rawOptions.onProbeFailure?.(error, request);
      } catch {
        // A diagnostic callback must not change readiness semantics.
      }
      const response = emptyResponse(503, options);
      response.headers.set('Retry-After', RETRY_AFTER_SECONDS);
      return response;
    }
  };
}
