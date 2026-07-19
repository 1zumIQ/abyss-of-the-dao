import 'server-only';

import { z } from 'zod';

import { hasNoQueryParameters } from '@/app/workshop/api/_lib/http';
import { packageVersionSchema, publisherIdSchema } from '@/modules/content/domain';
import {
  WorkshopRegistryProtocolSchemaVersion,
  exactReleaseDetailResponseEnvelopeSchemaV1,
  packageDetailResponseEnvelopeSchemaV1,
  packageListResponseEnvelopeSchemaV1,
  publisherDetailResponseEnvelopeSchemaV1,
  registryArtifactDownloadApiPath,
  registryReleaseReadmeRawApiPath,
  registryTargetsResponseEnvelopeSchemaV1,
  releaseAssetsResponseEnvelopeSchemaV1,
  releaseEntriesResponseEnvelopeSchemaV1,
  releaseHistoryResponseEnvelopeSchemaV1,
  releaseReadmeResponseEnvelopeSchemaV1,
  releaseRelationsResponseEnvelopeSchemaV1,
  type PackageListQueryV1,
  type PackageListResponseDataV1,
  type PublisherPackageListQueryV1,
  type PublicExactReleaseDetailV1,
  type PublicPackageDetailV1,
  type PublicPublisherDetailV1,
  type PublicReleaseAssetsV1,
  type PublicReleaseEntriesV1,
  type PublicReleaseHistoryV1,
  type PublicReleaseReadmeSourceV1,
  type PublicReleaseReadmeV1,
  type PublicReleaseRelationsV1,
  type RegistryTargetsQueryV1,
  type RegistryTargetsResponseDataV1,
} from '@/modules/registry/domain';
import { packageIdSchemaV1 } from '@/modules/resolution/domain';
import {
  encodeWorkshopBrowserJson,
  workshopBrowserJsonResponse,
  workshopEncodedBrowserJsonResponse,
} from '@/platform/browser-json';

import {
  WORKSHOP_REGISTRY_ARTIFACT_RESPONSE_HEADERS,
  workshopRegistryArtifactResponseMetadataSchemaV1,
  workshopRegistryArtifactRedirectSchemaV1,
  type WorkshopRegistryArtifactRedirectV1,
} from './contracts';
import {
  WORKSHOP_REGISTRY_NO_STORE_HEADERS,
  mapWorkshopRegistryHttpError,
  workshopRegistryHttpError,
} from './http';
import {
  parseWorkshopRegistryPackageListQuery,
  parseWorkshopRegistryPublisherPackageListQuery,
  parseWorkshopRegistryTargetsQuery,
} from './query';

type DynamicParameters = Readonly<Record<string, string>>;
type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

const packageParametersSchema = z.strictObject({
  packageId: packageIdSchemaV1,
});
const releaseParametersSchema = z.strictObject({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
});
const publisherParametersSchema = z.strictObject({
  publisherId: publisherIdSchema,
});

export type WorkshopRegistryPackageInput = z.infer<typeof packageParametersSchema>;
export type WorkshopRegistryReleaseInput = z.infer<typeof releaseParametersSchema>;
export type WorkshopRegistryPublisherInput = z.infer<typeof publisherParametersSchema>;

export type WorkshopRegistryRouteService = Readonly<{
  listPackages: (
    request: Request,
    query: PackageListQueryV1,
    environment?: WorkshopEnvironment,
  ) => Promise<PackageListResponseDataV1>;
  getLatestPackage: (
    request: Request,
    input: WorkshopRegistryPackageInput,
    environment?: WorkshopEnvironment,
  ) => Promise<PublicPackageDetailV1>;
  getReleaseHistory: (
    request: Request,
    input: WorkshopRegistryPackageInput,
    environment?: WorkshopEnvironment,
  ) => Promise<PublicReleaseHistoryV1>;
  getExactRelease: (
    request: Request,
    input: WorkshopRegistryReleaseInput,
    environment?: WorkshopEnvironment,
  ) => Promise<PublicExactReleaseDetailV1>;
  getReleaseReadme: (
    request: Request,
    input: WorkshopRegistryReleaseInput,
    environment?: WorkshopEnvironment,
  ) => Promise<PublicReleaseReadmeV1>;
  getReleaseReadmeSource: (
    request: Request,
    input: WorkshopRegistryReleaseInput,
    environment?: WorkshopEnvironment,
  ) => Promise<PublicReleaseReadmeSourceV1>;
  getReleaseEntries: (
    request: Request,
    input: WorkshopRegistryReleaseInput,
    environment?: WorkshopEnvironment,
  ) => Promise<PublicReleaseEntriesV1>;
  getReleaseAssets: (
    request: Request,
    input: WorkshopRegistryReleaseInput,
    environment?: WorkshopEnvironment,
  ) => Promise<PublicReleaseAssetsV1>;
  getReleaseRelations: (
    request: Request,
    input: WorkshopRegistryReleaseInput,
    environment?: WorkshopEnvironment,
  ) => Promise<PublicReleaseRelationsV1>;
  getPublisher: (
    request: Request,
    input: WorkshopRegistryPublisherInput,
    environment?: WorkshopEnvironment,
  ) => Promise<PublicPublisherDetailV1>;
  listPublisherPackages: (
    request: Request,
    publisherId: string,
    query: PublisherPackageListQueryV1,
    environment?: WorkshopEnvironment,
  ) => Promise<PackageListResponseDataV1>;
  listTargets: (
    request: Request,
    query: RegistryTargetsQueryV1,
    environment?: WorkshopEnvironment,
  ) => Promise<RegistryTargetsResponseDataV1>;
  getArtifactRedirect: (
    request: Request,
    input: WorkshopRegistryReleaseInput,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopRegistryArtifactRedirectV1>;
}>;

export type WorkshopRegistryHandlerDependencies = Readonly<{
  environment: WorkshopEnvironment;
  getRequestService: () => WorkshopRegistryRouteService;
}>;

async function readParameters<Parameters>(
  params: Promise<DynamicParameters>,
  schema: z.ZodType<Parameters>,
): Promise<Parameters | null> {
  try {
    const parsed = schema.safeParse(await params);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function exactReleaseMatchesRequest(
  release: PublicExactReleaseDetailV1,
  input: WorkshopRegistryReleaseInput,
): boolean {
  return release.packageId === input.packageId
    && release.version === input.version
    && release.artifact.downloadUrl === registryArtifactDownloadApiPath(
      input.packageId,
      input.version,
  );
}

function releasePartitionMatchesRequest(
  partition: Readonly<{ packageId: string; version: string }>,
  input: WorkshopRegistryReleaseInput,
): boolean {
  return partition.packageId === input.packageId
    && partition.version === input.version;
}

function latestPackageMatchesRequest(
  detail: PublicPackageDetailV1,
  input: WorkshopRegistryPackageInput,
): boolean {
  return detail.packageId === input.packageId
    && detail.latestRelease.artifact.downloadUrl === registryArtifactDownloadApiPath(
      detail.packageId,
      detail.latestRelease.version,
    );
}

function artifactRedirectHeaders(
  redirect: WorkshopRegistryArtifactRedirectV1,
): Headers {
  const responseMetadata = workshopRegistryArtifactResponseMetadataSchemaV1.parse({
    sha256: redirect.artifact.sha256,
    byteLength: redirect.artifact.byteLength,
  });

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

function rawReadmeHeaders(byteLength: number): Headers {
  return new Headers({
    ...WORKSHOP_REGISTRY_NO_STORE_HEADERS,
    'Content-Disposition': 'inline; filename="README.md"',
    'Content-Length': String(byteLength),
    'Content-Security-Policy': "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox",
    'Content-Type': 'text/markdown; charset=utf-8',
    'Referrer-Policy': 'no-referrer',
  });
}

export function createWorkshopRegistryHttpHandlers(
  dependencies: WorkshopRegistryHandlerDependencies,
) {
  function disabled(): Response | null {
    return dependencies.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true'
      ? null
      : workshopRegistryHttpError('NOT_FOUND');
  }

  async function listPackages(request: Request): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    if (request.method !== 'GET') return workshopRegistryHttpError('INVALID_REQUEST');
    const query = parseWorkshopRegistryPackageListQuery(request);
    if (!query) return workshopRegistryHttpError('INVALID_REQUEST');

    try {
      const data = await dependencies.getRequestService().listPackages(
        request,
        query,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(packageListResponseEnvelopeSchemaV1, {
        schemaVersion: WorkshopRegistryProtocolSchemaVersion,
        data,
      }, { headers: WORKSHOP_REGISTRY_NO_STORE_HEADERS });
    } catch (error) {
      return mapWorkshopRegistryHttpError(error);
    }
  }

  async function getLatestPackage(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const input = await readParameters(params, packageParametersSchema);
    if (!input) return workshopRegistryHttpError('NOT_FOUND');
    if (request.method !== 'GET' || !hasNoQueryParameters(request)) {
      return workshopRegistryHttpError('INVALID_REQUEST');
    }

    try {
      const envelope = encodeWorkshopBrowserJson(packageDetailResponseEnvelopeSchemaV1, {
        schemaVersion: WorkshopRegistryProtocolSchemaVersion,
        data: await dependencies.getRequestService().getLatestPackage(
          request,
          input,
          dependencies.environment,
        ),
      });
      if (!latestPackageMatchesRequest(envelope.value.data, input)) {
        throw new TypeError('Registry package detail does not match the request');
      }
      return workshopEncodedBrowserJsonResponse(envelope, {
        headers: WORKSHOP_REGISTRY_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapWorkshopRegistryHttpError(error);
    }
  }

  async function getReleaseHistory(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const input = await readParameters(params, packageParametersSchema);
    if (!input) return workshopRegistryHttpError('NOT_FOUND');
    if (request.method !== 'GET' || !hasNoQueryParameters(request)) {
      return workshopRegistryHttpError('INVALID_REQUEST');
    }

    try {
      const envelope = encodeWorkshopBrowserJson(releaseHistoryResponseEnvelopeSchemaV1, {
        schemaVersion: WorkshopRegistryProtocolSchemaVersion,
        data: await dependencies.getRequestService().getReleaseHistory(
          request,
          input,
          dependencies.environment,
        ),
      });
      if (envelope.value.data.packageId !== input.packageId) {
        throw new TypeError('Registry release history does not match the request');
      }
      return workshopEncodedBrowserJsonResponse(envelope, {
        headers: WORKSHOP_REGISTRY_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapWorkshopRegistryHttpError(error);
    }
  }

  async function getExactRelease(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const input = await readParameters(params, releaseParametersSchema);
    if (!input) return workshopRegistryHttpError('NOT_FOUND');
    if (request.method !== 'GET' || !hasNoQueryParameters(request)) {
      return workshopRegistryHttpError('INVALID_REQUEST');
    }

    try {
      const envelope = encodeWorkshopBrowserJson(exactReleaseDetailResponseEnvelopeSchemaV1, {
        schemaVersion: WorkshopRegistryProtocolSchemaVersion,
        data: await dependencies.getRequestService().getExactRelease(
          request,
          input,
          dependencies.environment,
        ),
      });
      if (!exactReleaseMatchesRequest(envelope.value.data, input)) {
        throw new TypeError('Registry release detail does not match the request');
      }
      return workshopEncodedBrowserJsonResponse(envelope, {
        headers: WORKSHOP_REGISTRY_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapWorkshopRegistryHttpError(error);
    }
  }

  async function getReleaseReadme(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const input = await readParameters(params, releaseParametersSchema);
    if (!input) return workshopRegistryHttpError('NOT_FOUND');
    if (request.method !== 'GET' || !hasNoQueryParameters(request)) {
      return workshopRegistryHttpError('INVALID_REQUEST');
    }

    try {
      const envelope = encodeWorkshopBrowserJson(releaseReadmeResponseEnvelopeSchemaV1, {
        schemaVersion: WorkshopRegistryProtocolSchemaVersion,
        data: await dependencies.getRequestService().getReleaseReadme(
          request,
          input,
          dependencies.environment,
        ),
      });
      if (
        !releasePartitionMatchesRequest(envelope.value.data, input)
        || envelope.value.data.rawUrl !== registryReleaseReadmeRawApiPath(
          input.packageId,
          input.version,
        )
      ) {
        throw new TypeError('Registry README preview does not match the request');
      }
      return workshopEncodedBrowserJsonResponse(envelope, {
        headers: WORKSHOP_REGISTRY_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapWorkshopRegistryHttpError(error);
    }
  }

  async function getReleaseReadmeRaw(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const input = await readParameters(params, releaseParametersSchema);
    if (!input) return workshopRegistryHttpError('NOT_FOUND');
    if (request.method !== 'GET' || !hasNoQueryParameters(request)) {
      return workshopRegistryHttpError('INVALID_REQUEST');
    }

    try {
      const source = await dependencies.getRequestService().getReleaseReadmeSource(
        request,
        input,
        dependencies.environment,
      );
      if (!releasePartitionMatchesRequest(source, input)) {
        throw new TypeError('Registry raw README does not match the request');
      }
      if (source.readme === null) return workshopRegistryHttpError('NOT_FOUND');
      const byteLength = Buffer.byteLength(source.readme, 'utf8');
      return new Response(source.readme, { headers: rawReadmeHeaders(byteLength) });
    } catch (error) {
      return mapWorkshopRegistryHttpError(error);
    }
  }

  async function getReleaseEntries(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const input = await readParameters(params, releaseParametersSchema);
    if (!input) return workshopRegistryHttpError('NOT_FOUND');
    if (request.method !== 'GET' || !hasNoQueryParameters(request)) {
      return workshopRegistryHttpError('INVALID_REQUEST');
    }

    try {
      const envelope = encodeWorkshopBrowserJson(releaseEntriesResponseEnvelopeSchemaV1, {
        schemaVersion: WorkshopRegistryProtocolSchemaVersion,
        data: await dependencies.getRequestService().getReleaseEntries(
          request,
          input,
          dependencies.environment,
        ),
      });
      if (!releasePartitionMatchesRequest(envelope.value.data, input)) {
        throw new TypeError('Registry release entries do not match the request');
      }
      return workshopEncodedBrowserJsonResponse(envelope, {
        headers: WORKSHOP_REGISTRY_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapWorkshopRegistryHttpError(error);
    }
  }

  async function getReleaseAssets(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const input = await readParameters(params, releaseParametersSchema);
    if (!input) return workshopRegistryHttpError('NOT_FOUND');
    if (request.method !== 'GET' || !hasNoQueryParameters(request)) {
      return workshopRegistryHttpError('INVALID_REQUEST');
    }

    try {
      const envelope = encodeWorkshopBrowserJson(releaseAssetsResponseEnvelopeSchemaV1, {
        schemaVersion: WorkshopRegistryProtocolSchemaVersion,
        data: await dependencies.getRequestService().getReleaseAssets(
          request,
          input,
          dependencies.environment,
        ),
      });
      if (!releasePartitionMatchesRequest(envelope.value.data, input)) {
        throw new TypeError('Registry release assets do not match the request');
      }
      return workshopEncodedBrowserJsonResponse(envelope, {
        headers: WORKSHOP_REGISTRY_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapWorkshopRegistryHttpError(error);
    }
  }

  async function getReleaseRelations(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const input = await readParameters(params, releaseParametersSchema);
    if (!input) return workshopRegistryHttpError('NOT_FOUND');
    if (request.method !== 'GET' || !hasNoQueryParameters(request)) {
      return workshopRegistryHttpError('INVALID_REQUEST');
    }

    try {
      const envelope = encodeWorkshopBrowserJson(releaseRelationsResponseEnvelopeSchemaV1, {
        schemaVersion: WorkshopRegistryProtocolSchemaVersion,
        data: await dependencies.getRequestService().getReleaseRelations(
          request,
          input,
          dependencies.environment,
        ),
      });
      if (
        !releasePartitionMatchesRequest(envelope.value.data, input)
        || envelope.value.data.completeArtifactUrl !== registryArtifactDownloadApiPath(
          input.packageId,
          input.version,
        )
      ) {
        throw new TypeError('Registry release relations do not match the request');
      }
      return workshopEncodedBrowserJsonResponse(envelope, {
        headers: WORKSHOP_REGISTRY_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapWorkshopRegistryHttpError(error);
    }
  }

  async function getPublisher(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const input = await readParameters(params, publisherParametersSchema);
    if (!input) return workshopRegistryHttpError('NOT_FOUND');
    if (request.method !== 'GET' || !hasNoQueryParameters(request)) {
      return workshopRegistryHttpError('INVALID_REQUEST');
    }

    try {
      const envelope = encodeWorkshopBrowserJson(publisherDetailResponseEnvelopeSchemaV1, {
        schemaVersion: WorkshopRegistryProtocolSchemaVersion,
        data: await dependencies.getRequestService().getPublisher(
          request,
          input,
          dependencies.environment,
        ),
      });
      if (envelope.value.data.publisherId !== input.publisherId) {
        throw new TypeError('Registry publisher detail does not match the request');
      }
      return workshopEncodedBrowserJsonResponse(envelope, {
        headers: WORKSHOP_REGISTRY_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapWorkshopRegistryHttpError(error);
    }
  }

  async function listPublisherPackages(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const input = await readParameters(params, publisherParametersSchema);
    if (!input) return workshopRegistryHttpError('NOT_FOUND');
    if (request.method !== 'GET') return workshopRegistryHttpError('INVALID_REQUEST');
    const query = parseWorkshopRegistryPublisherPackageListQuery(request);
    if (!query) return workshopRegistryHttpError('INVALID_REQUEST');

    try {
      const envelope = encodeWorkshopBrowserJson(packageListResponseEnvelopeSchemaV1, {
        schemaVersion: WorkshopRegistryProtocolSchemaVersion,
        data: await dependencies.getRequestService().listPublisherPackages(
          request,
          input.publisherId,
          query,
          dependencies.environment,
        ),
      });
      if (envelope.value.data.items.some((item) => (
        item.type !== 'mod'
        || item.publisher.publisherId !== input.publisherId
      ))) {
        throw new TypeError('Registry publisher package list escaped its scope');
      }
      return workshopEncodedBrowserJsonResponse(envelope, {
        headers: WORKSHOP_REGISTRY_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapWorkshopRegistryHttpError(error);
    }
  }

  async function listTargets(request: Request): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    if (request.method !== 'GET') return workshopRegistryHttpError('INVALID_REQUEST');
    const query = parseWorkshopRegistryTargetsQuery(request);
    if (!query) return workshopRegistryHttpError('INVALID_REQUEST');

    try {
      return workshopBrowserJsonResponse(registryTargetsResponseEnvelopeSchemaV1, {
        schemaVersion: WorkshopRegistryProtocolSchemaVersion,
        data: await dependencies.getRequestService().listTargets(
          request,
          query,
          dependencies.environment,
        ),
      }, { headers: WORKSHOP_REGISTRY_NO_STORE_HEADERS });
    } catch (error) {
      return mapWorkshopRegistryHttpError(error);
    }
  }

  async function getArtifact(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const input = await readParameters(params, releaseParametersSchema);
    if (!input) return workshopRegistryHttpError('NOT_FOUND');
    if (
      (request.method !== 'GET' && request.method !== 'HEAD')
      || !hasNoQueryParameters(request)
    ) {
      return workshopRegistryHttpError('INVALID_REQUEST');
    }

    try {
      const redirect = workshopRegistryArtifactRedirectSchemaV1.parse(
        await dependencies.getRequestService().getArtifactRedirect(
          request,
          input,
          dependencies.environment,
        ),
      );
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
      return mapWorkshopRegistryHttpError(error);
    }
  }

  return Object.freeze({
    listPackages,
    getLatestPackage,
    getReleaseHistory,
    getExactRelease,
    getReleaseReadme,
    getReleaseReadmeRaw,
    getReleaseEntries,
    getReleaseAssets,
    getReleaseRelations,
    getPublisher,
    listPublisherPackages,
    listTargets,
    getArtifact,
  });
}
