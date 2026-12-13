import { registryArtifactDownloadApiPath } from '@daoyuan/domain/registry/artifact-download';
import 'server-only';

import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { z } from 'zod';

import {
  ArtifactDownloadStepError,
  runArtifactDownloadStep,
} from '@daoyuan/registry/server/artifact-download-runtime';
import {
  type ArtifactConsumerAuthenticator,
} from '@daoyuan/registry/server/artifact-consumer-auth';
import {
  type ArtifactDownloadService,
} from '@daoyuan/registry/server/artifact-download-service';
import type { admitWorkshopSiteRequest } from '@/platform/providers/site-rate-limit';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { workshopValidatedBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import type { WorkshopHttpFailureOutcome } from '@daoyuan/workshop-observability/failure';
import { mapAndReportWorkshopHttpFailure } from '@daoyuan/workshop-observability/server/reporter';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';
import {
  respondWorkshopRoute,
  runWorkshopRoute,
  workshopRouteStep,
} from '@/app/workshop/api/_lib/http-effect';
import { runPromise } from '@daoyuan/effect-kit/run';

import {
  projectWorkshopRegistryHttpError,
  workshopRegistryHttpError,
} from './http';

const ARTIFACT_RESPONSE_HEADERS = Object.freeze({
  sha256: 'X-Daoyuan-Artifact-SHA256',
  byteLength: 'X-Daoyuan-Artifact-Byte-Length',
} as const);

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;
type AuthenticatedArtifactConsumer = Extract<
  Awaited<ReturnType<ArtifactConsumerAuthenticator>>,
  Readonly<{ kind: 'authenticated' }>
>['principal'];
type DynamicParameters = Readonly<Record<string, string>>;

const artifactParametersSchema = z.strictObject({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
});

function privateHeaders(): Headers {
  return new Headers({
    ...WORKSHOP_API_NO_STORE_HEADERS,
    'Referrer-Policy': 'no-referrer',
  });
}

function hasCanonicalRequestShape(
  request: Request,
  method: 'GET' | 'HEAD',
  packageId: string,
  version: string,
): boolean {
  try {
    const url = new URL(request.url);
    return request.method === method
      && url.search === ''
      && url.hash === ''
      && url.pathname === registryArtifactDownloadApiPath(packageId, version)
      && !request.headers.has('content-length')
      && !request.headers.has('transfer-encoding')
      && request.body === null;
  } catch {
    return false;
  }
}

function artifactUnavailable(): Response {
  return workshopRegistryHttpError('SERVICE_UNAVAILABLE', {
    'Referrer-Policy': 'no-referrer',
    'Retry-After': '5',
  });
}

/** Every admission failure answers a retryable 503; its record keeps the limiter step's projection. */
function projectArtifactAdmissionFailure(error: unknown): WorkshopHttpFailureOutcome {
  return {
    response: artifactUnavailable(),
    status: 503,
    code: 'SERVICE_UNAVAILABLE',
    errorProjection: error instanceof ArtifactDownloadStepError ? error.projection : undefined,
  };
}

/** A missing package or release keeps its Registry status; anything else is a retryable 503. */
function projectArtifactIssueFailure(error: unknown): WorkshopHttpFailureOutcome {
  const mapped = projectWorkshopRegistryHttpError(
    error instanceof ArtifactDownloadStepError ? error.cause : error,
  );
  const errorProjection = error instanceof ArtifactDownloadStepError ? error.projection : undefined;
  if (mapped.status !== 503) return { ...mapped, errorProjection };
  return { response: artifactUnavailable(), status: 503, code: 'SERVICE_UNAVAILABLE', errorProjection };
}

export function createWorkshopPrivateArtifactHttpHandlers(dependencies: Readonly<{
  environment: WorkshopEnvironment;
  authenticate: ArtifactConsumerAuthenticator;
  admitSiteRequest: typeof admitWorkshopSiteRequest;
  service: ArtifactDownloadService;
  /** Times the limiter step for its failure diagnostics, in monotonic milliseconds; `performance.now` by default. */
  stepClock?: () => number;
}>) {
  /** The site quota for one consumer, timed and classified as the limiter step. */
  const admitArtifactDownload = Effect.fn('registry.admit_artifact_download')(function* (
    input: z.infer<typeof artifactParametersSchema>,
    method: 'GET' | 'HEAD',
    principal: AuthenticatedArtifactConsumer,
  ) {
    return yield* workshopRouteStep(() => runArtifactDownloadStep('limiter', () => dependencies.admitSiteRequest(
      principal.subject, dependencies.environment,
    ), { ...input, method, consumerTransport: principal.transport }, dependencies.stepClock), projectArtifactAdmissionFailure);
  });

  function handle(
    method: 'GET' | 'HEAD',
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      if (dependencies.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
        return workshopRegistryHttpError('NOT_FOUND');
      }
      const input = yield* readWorkshopRouteParameters(params, artifactParametersSchema);
      if (
        input === null
        || !hasCanonicalRequestShape(
          request,
          method,
          input.packageId,
          input.version,
        )
      ) {
        return workshopRegistryHttpError('INVALID_REQUEST');
      }

      const requestUrl = new URL(request.url);
      const authentication = yield* portStep(() => dependencies.authenticate(request, {
        method,
        canonicalPath: requestUrl.pathname,
      }, dependencies.environment));
      if (authentication.kind === 'unauthenticated') {
        return workshopRegistryHttpError('UNAUTHORIZED', {
          'Referrer-Policy': 'no-referrer',
        });
      }
      if (authentication.kind === 'unavailable') {
        return mapAndReportWorkshopHttpFailure(
          new Error('Artifact consumer authentication is unavailable', { cause: authentication.cause }),
          'registry', 'authenticate_artifact_download',
          () => workshopRegistryHttpError('SERVICE_UNAVAILABLE', {
            'Referrer-Policy': 'no-referrer', 'Retry-After': '5',
          }),
          request,
        );
      }

      const admission = yield* portStep(() => runWorkshopRoute(admitArtifactDownload(input, method, authentication.principal), {
        request,
        subsystem: 'registry',
        operation: 'admit_artifact_download',
        project: projectArtifactAdmissionFailure,
      }));
      if (admission instanceof Response) return admission;
      if (!admission.allowed) {
        return workshopRegistryHttpError('RATE_LIMITED', {
          'Referrer-Policy': 'no-referrer',
          'Retry-After': String(admission.retryAfterSeconds),
        });
      }

      return yield* portStep(() => respondWorkshopRoute('registry', Effect.gen(function* () {
        if (method === 'HEAD') {
          const preflight = yield* portStep(() => dependencies.service.preflight(input));
          const headers = privateHeaders();
          headers.set('Content-Length', '0');
          headers.set(
            ARTIFACT_RESPONSE_HEADERS.sha256,
            preflight.artifact.sha256,
          );
          headers.set(
            ARTIFACT_RESPONSE_HEADERS.byteLength,
            String(preflight.artifact.byteLength),
          );
          return new Response(null, { status: 200, headers });
        }

        const capability = yield* portStep(() => dependencies.service.issue({
          ...input,
          consumerIdentifier: authentication.principal.identifier,
        }));
        // The service validated the capability; the consumer decodes the Envelope.
        return workshopValidatedBrowserJsonResponse(
          { schemaVersion: 1, data: capability },
          { status: 200, headers: privateHeaders() },
        );
      }), {
        request,
        subsystem: 'registry',
        operation: method === 'HEAD' ? 'preflight_private_artifact' : 'issue_private_artifact',
        project: projectArtifactIssueFailure,
      }));
    }));
  }

  return Object.freeze({
    GET: (request: Request, params: Promise<DynamicParameters>) => (
      handle('GET', request, params)
    ),
    HEAD: (request: Request, params: Promise<DynamicParameters>) => runPromise(Effect.gen(function* () {
      const response = yield* portStep(() => handle('HEAD', request, params));
      return response.body === null ? response : new Response(null, {
        status: response.status,
        headers: response.headers,
      });
    })),
  });
}
