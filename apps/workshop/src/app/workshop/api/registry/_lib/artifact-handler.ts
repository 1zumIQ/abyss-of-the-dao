import 'server-only';

import { z } from 'zod';

import { hasNoQueryParameters } from '@/app/workshop/api/_lib/http';
import { packageVersionSchema } from '@/modules/content/domain';
import { packageIdSchemaV1 } from '@/modules/resolution/domain';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';

import {
  WORKSHOP_REGISTRY_ARTIFACT_RESPONSE_HEADERS,
  workshopRegistryArtifactHttpRedirectSchemaV1,
  workshopRegistryArtifactResponseMetadataSchemaV1,
  type WorkshopRegistryArtifactHttpRedirectV1,
} from './contracts';
import {
  WORKSHOP_REGISTRY_NO_STORE_HEADERS,
  projectWorkshopRegistryHttpError,
  workshopRegistryHttpError,
} from './http';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;
type DynamicParameters = Readonly<Record<string, string>>;

const artifactParametersSchema = z.strictObject({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
});

export type WorkshopRegistryArtifactInput = z.infer<
  typeof artifactParametersSchema
>;

export type WorkshopRegistryArtifactRedirectCandidate = Readonly<{
  packageId: string;
  version: string;
  artifact: Readonly<{
    sha256: string;
    byteLength: number;
  }>;
  location: string;
}>;

export type WorkshopRegistryArtifactHandlerDependencies = Readonly<{
  environment: WorkshopEnvironment;
  getArtifactRedirect: (
    request: Request,
    input: WorkshopRegistryArtifactInput,
    environment: WorkshopEnvironment,
  ) => Promise<WorkshopRegistryArtifactRedirectCandidate>;
}>;

async function readParameters(
  params: Promise<DynamicParameters>,
): Promise<WorkshopRegistryArtifactInput | null> {
  try {
    const parsed = artifactParametersSchema.safeParse(await params);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function normalizeRedirect(
  candidate: WorkshopRegistryArtifactRedirectCandidate,
): WorkshopRegistryArtifactHttpRedirectV1 {
  return workshopRegistryArtifactHttpRedirectSchemaV1.parse({
    packageId: candidate.packageId,
    version: candidate.version,
    artifact: {
      sha256: candidate.artifact.sha256,
      byteLength: candidate.artifact.byteLength,
    },
    location: candidate.location,
  });
}

function artifactRedirectHeaders(
  redirect: WorkshopRegistryArtifactHttpRedirectV1,
): Headers {
  const responseMetadata = workshopRegistryArtifactResponseMetadataSchemaV1.parse(
    redirect.artifact,
  );

  return new Headers({
    ...WORKSHOP_REGISTRY_NO_STORE_HEADERS,
    'Content-Length': '0',
    Location: redirect.location,
    'Referrer-Policy': 'no-referrer',
    [WORKSHOP_REGISTRY_ARTIFACT_RESPONSE_HEADERS.sha256]: responseMetadata.sha256,
    [WORKSHOP_REGISTRY_ARTIFACT_RESPONSE_HEADERS.byteLength]: String(
      responseMetadata.byteLength,
    ),
  });
}

/** Shared GET/HEAD behavior; the injected reader owns visibility authority. */
export function createWorkshopRegistryArtifactHttpHandler(
  dependencies: WorkshopRegistryArtifactHandlerDependencies,
) {
  return async function getArtifact(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    if (dependencies.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return workshopRegistryHttpError('NOT_FOUND');
    }
    const input = await readParameters(params);
    if (!input) return workshopRegistryHttpError('NOT_FOUND');
    if (
      (request.method !== 'GET' && request.method !== 'HEAD')
      || !hasNoQueryParameters(request)
    ) {
      return workshopRegistryHttpError('INVALID_REQUEST');
    }

    try {
      const redirect = normalizeRedirect(await dependencies.getArtifactRedirect(
        request,
        input,
        dependencies.environment,
      ));
      if (
        redirect.packageId !== input.packageId
        || redirect.version !== input.version
      ) {
        throw new TypeError('Registry artifact does not match the request');
      }
      return new Response(null, {
        status: 307,
        headers: artifactRedirectHeaders(redirect),
      });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'registry',
        'get_artifact',
        projectWorkshopRegistryHttpError,
        request,
      );
    }
  };
}
