import { registryArtifactDownloadApiPath } from '@daoyuan/domain/registry/artifact-download';
import 'server-only';

import { z } from 'zod';

import {
  artifactDownloadCapabilityResponseEnvelopeSchemaV1,
} from '@daoyuan/domain/registry/artifact-download';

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
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { mapAndReportWorkshopHttpFailure } from '@daoyuan/workshop-observability/server/reporter';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';

import {
  projectWorkshopRegistryHttpError,
  workshopRegistryHttpError,
} from './http';

const ARTIFACT_RESPONSE_HEADERS = Object.freeze({
  sha256: 'X-Daoyuan-Artifact-SHA256',
  byteLength: 'X-Daoyuan-Artifact-Byte-Length',
} as const);

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;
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

export function createWorkshopPrivateArtifactHttpHandlers(dependencies: Readonly<{
  environment: WorkshopEnvironment;
  authenticate: ArtifactConsumerAuthenticator;
  admitSiteRequest: typeof admitWorkshopSiteRequest;
  service: ArtifactDownloadService;
}>) {
  async function handle(
    method: 'GET' | 'HEAD',
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    if (dependencies.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return workshopRegistryHttpError('NOT_FOUND');
    }
    const input = await readWorkshopRouteParameters(params, artifactParametersSchema);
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
    const authentication = await dependencies.authenticate(request, {
      method,
      canonicalPath: requestUrl.pathname,
    }, dependencies.environment);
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

    let admission;
    try {
      admission = await runArtifactDownloadStep('limiter', () => dependencies.admitSiteRequest(
        authentication.principal.subject, dependencies.environment,
      ), { ...input, method, consumerTransport: authentication.principal.transport });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'registry',
        'admit_artifact_download',
        () => ({
          response: workshopRegistryHttpError('SERVICE_UNAVAILABLE', {
            'Referrer-Policy': 'no-referrer',
            'Retry-After': '5',
          }),
          status: 503,
          code: 'SERVICE_UNAVAILABLE',
          errorProjection: error instanceof ArtifactDownloadStepError ? error.projection : undefined,
        }),
        request,
      );
    }
    if (!admission.allowed) {
      return workshopRegistryHttpError('RATE_LIMITED', {
        'Referrer-Policy': 'no-referrer',
        'Retry-After': String(admission.retryAfterSeconds),
      });
    }

    try {
      if (method === 'HEAD') {
        const preflight = await dependencies.service.preflight(input);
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

      const capability = await dependencies.service.issue({
        ...input,
        consumerIdentifier: authentication.principal.identifier,
      });
      return workshopBrowserJsonResponse(
        artifactDownloadCapabilityResponseEnvelopeSchemaV1,
        {
          schemaVersion: 1,
          data: capability,
        },
        { status: 200, headers: privateHeaders() },
      );
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'registry',
        method === 'HEAD'
          ? 'preflight_private_artifact'
          : 'issue_private_artifact',
        (caught) => {
          const mapped = projectWorkshopRegistryHttpError(
            caught instanceof ArtifactDownloadStepError ? caught.cause : caught,
          );
          const outcome = {
            ...mapped,
            errorProjection: caught instanceof ArtifactDownloadStepError ? caught.projection : undefined,
          };
          if (outcome.status !== 503) return outcome;
          return {
            response: workshopRegistryHttpError('SERVICE_UNAVAILABLE', {
              'Referrer-Policy': 'no-referrer',
              'Retry-After': '5',
            }),
            status: 503,
            code: 'SERVICE_UNAVAILABLE',
            errorProjection: outcome.errorProjection,
          };
        },
        request,
      );
    }
  }

  return Object.freeze({
    GET: (request: Request, params: Promise<DynamicParameters>) => (
      handle('GET', request, params)
    ),
    HEAD: async (request: Request, params: Promise<DynamicParameters>) => {
      const response = await handle('HEAD', request, params);
      return response.body === null ? response : new Response(null, {
        status: response.status,
        headers: response.headers,
      });
    },
  });
}
