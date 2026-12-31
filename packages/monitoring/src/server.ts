import 'server-only';

import * as Effect from 'effect/Effect';

import { readBearerCredential, secretsEqual } from '@daoyuan/crypto/secret';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { productionReadinessSecretSchema } from '@daoyuan/monitoring/production-readiness-secret';
import { resolveRuntimeEnvironment } from '@daoyuan/schema/runtime-environment';
import * as z from 'zod';

export const PRODUCTION_READINESS_SECRET_VARIABLE =
  'DAOYUAN_PRODUCTION_READINESS_SECRET' as const;

export type MonitoringEnvironment =
  Readonly<Record<string, string | undefined>>;

export type MonitoringZone = z.output<typeof zoneSchema>;

export type MonitoringRouteOptions = Readonly<{
  component: string;
  zone: MonitoringZone;
  /**
   * Delivery-specific CDN directives for a `no-store` response, produced by
   * the consuming app's cache-header provider. Shared response headers win.
   */
  cdnHeaders: Readonly<Record<string, string>>;
  environment: () => MonitoringEnvironment;
  isEnabled?: (environment: MonitoringEnvironment) => boolean;
}>;

export type ProductionReadinessRouteOptions = MonitoringRouteOptions & Readonly<{
  probe: (environment: MonitoringEnvironment) => Promise<void>;
  /**
   * Called for every request an enabled route answers 404 because its
   * configuration is unusable. The answer never says so.
   */
  onConfigurationInvalid?: (reason: 'environment_invalid' | 'secret_missing' | 'secret_malformed', request: Request) => void;
  onProbeFailure?: (error: unknown, request: Request) => void;
}>;

const componentSchema = z.string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u);
const zoneSchema = z.enum(['wiki', 'workshop']);

const RETRY_AFTER_SECONDS = '5';

type ResolvedMonitoringRouteOptions = Required<MonitoringRouteOptions>;

function resolveOptions(
  options: MonitoringRouteOptions,
): ResolvedMonitoringRouteOptions {
  return Object.freeze({
    component: componentSchema.parse(options.component),
    zone: zoneSchema.parse(options.zone),
    cdnHeaders: Object.freeze({ ...options.cdnHeaders }),
    environment: options.environment,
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

function hasValidBearerSecret(
  request: Request,
  expectedSecret: string,
): boolean {
  const candidate = readBearerCredential(request);
  if (
    candidate === null
    || !productionReadinessSecretSchema.safeParse(candidate).success
  ) {
    return false;
  }
  return secretsEqual(candidate, expectedSecret);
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
    // A request whose URL cannot be parsed is not the canonical one; the route answers it as unknown.
    return false;
  }
}

export function createHealthzHandler(
  rawOptions: MonitoringRouteOptions,
): () => Response {
  const options = resolveOptions(rawOptions);
  return function healthz(): Response {
    return emptyResponse(options.isEnabled(options.environment()) ? 204 : 404, options);
  };
}

export function createProductionReadinessHandler(
  rawOptions: ProductionReadinessRouteOptions,
): (request: Request) => Promise<Response> {
  const options = resolveOptions(rawOptions);

  return function readiness(request: Request): Promise<Response> {
    return runPromise(Effect.suspend(() => respond(request)));
  };

  function respond(request: Request): Effect.Effect<Response> {
    const environment = options.environment();
    const runtime = resolveRuntimeEnvironment(environment).environment;
    if (!options.isEnabled(environment) || (runtime !== null && runtime !== 'production')) {
      return Effect.succeed(emptyResponse(404, options));
    }
    const configured = environment[PRODUCTION_READINESS_SECRET_VARIABLE];
    const secret = productionReadinessSecretSchema.safeParse(configured);
    if (runtime === null || !secret.success) {
      rawOptions.onConfigurationInvalid?.(
        runtime === null ? 'environment_invalid' : configured ? 'secret_malformed' : 'secret_missing',
        request,
      );
      return Effect.succeed(emptyResponse(404, options));
    }
    if (!hasValidBearerSecret(request, secret.data)) {
      return Effect.succeed(emptyResponse(401, options));
    }
    if (!hasCanonicalRequestShape(request)) {
      return Effect.succeed(emptyResponse(400, options));
    }

    return portStep(() => rawOptions.probe(environment)).pipe(
      Effect.map(() => emptyResponse(204, options)),
      Effect.catch((error) => Effect.sync(() => {
        try {
          rawOptions.onProbeFailure?.(error, request);
        // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- onProbeFailure is the reporter for this probe failure; its own failure has no channel left and must not change the 503 readiness answer.
        } catch {}
        const response = emptyResponse(503, options);
        response.headers.set('Retry-After', RETRY_AFTER_SECONDS);
        return response;
      })),
    );
  }
}
