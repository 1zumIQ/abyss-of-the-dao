import { registryArtifactDownloadApiPath } from '@daoyuan/domain/registry/artifact-download';
import 'server-only';

import { z } from 'zod';

import {
  hasNoQueryParameters,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';
import { packageVersionSchema, publisherIdSchema } from '@daoyuan/domain/mod-content/manifest';
import {
  WorkshopRegistryProtocolSchemaVersion,
  WorkshopRegistryPackageListResponseSchemaVersion,
  exactReleaseDetailResponseCodec,
  packageDetailResponseCodec,
  packageListResponseEnvelopeSchemaV1,
  publisherDetailResponseEnvelopeSchemaV1,
  registryTargetsResponseEnvelopeSchema,
  releaseAssetsResponseEnvelopeSchemaV1,
  releaseEntriesResponseCodec,
  releaseHistoryResponseCodec,
  releaseReadmeResponseEnvelopeSchemaV1,
  releaseRelationsResponseCodec,
  type PackageListQueryV1,
  type PackageListResponseDataV1,
  type PublisherPackageListQueryV1,
  type PublicExactReleaseDetail,
  type PublicPackageDetail,
  type PublicPublisherDetailV1,
  type PublicReleaseAssetsV1,
  type PublicReleaseEntries,
  type PublicReleaseHistoryV1,
  type PublicReleaseReadmeSourceV1,
  type PublicReleaseReadmeV1,
  type PublicReleaseRelations,
  type RegistryTargetsQueryV1,
  type RegistryTargetsResponseData,
} from '@daoyuan/registry/domain/contracts';
import {
  registryReleaseReadmeRawApiPath,
} from '@daoyuan/registry/domain/routes';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import {
  encodeWorkshopBrowserJson,
  encodeValidatedWorkshopBrowserJson,
  workshopEncodedBrowserJsonResponse,
  type EncodedWorkshopBrowserJson,
} from '@daoyuan/workshop-client/server/browser-json';

import { publicRegistryReadHeaders } from '@/platform/registry/public-cache-policy';
import type { RegistryPublicCacheScope } from '@daoyuan/registry/domain/public-cache-policy';

import {
  projectWorkshopRegistryHttpError,
  workshopRegistryHttpError,
} from './http';
import {
  parseWorkshopRegistryPackageListQuery,
  parseWorkshopRegistryPublisherPackageListQuery,
  parseWorkshopRegistryTargetsQuery,
} from './query';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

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

type PackageInput = z.infer<typeof packageParametersSchema>;
type ReleaseInput = z.infer<typeof releaseParametersSchema>;
type PublisherInput = z.infer<typeof publisherParametersSchema>;

export type WorkshopRegistryRouteService = Readonly<{
  listPackages: (query: PackageListQueryV1) => Promise<PackageListResponseDataV1>;
  getLatestPackage: (input: PackageInput) => Promise<PublicPackageDetail>;
  getReleaseHistory: (input: PackageInput) => Promise<PublicReleaseHistoryV1>;
  getExactRelease: (input: ReleaseInput) => Promise<PublicExactReleaseDetail>;
  getReleaseReadme: (input: ReleaseInput) => Promise<PublicReleaseReadmeV1>;
  getReleaseReadmeSource: (input: ReleaseInput) => Promise<PublicReleaseReadmeSourceV1>;
  getReleaseEntries: (input: ReleaseInput) => Promise<PublicReleaseEntries>;
  getReleaseAssets: (input: ReleaseInput) => Promise<PublicReleaseAssetsV1>;
  getReleaseRelations: (input: ReleaseInput) => Promise<PublicReleaseRelations>;
  getPublisher: (input: PublisherInput) => Promise<PublicPublisherDetailV1>;
  listPublisherPackages: (
    publisherId: string,
    query: PublisherPackageListQueryV1,
  ) => Promise<PackageListResponseDataV1>;
  listTargets: (query: RegistryTargetsQueryV1) => Promise<RegistryTargetsResponseData>;
}>;

type Dependencies = Readonly<{
  environment: WorkshopEnvironment;
  getRequestService: () => WorkshopRegistryRouteService;
  /** The materialized reader validates each projection at its owning schema. */
  validatedProjections?: true;
}>;

function exactReleaseMatchesRequest(
  release: PublicExactReleaseDetail,
  input: ReleaseInput,
): boolean {
  return release.packageId === input.packageId
    && release.version === input.version
    && (
      release.availability === 'yanked'
        ? release.artifact.downloadUrl === null
        : release.artifact.downloadUrl === registryArtifactDownloadApiPath(
            input.packageId,
            input.version,
          )
    );
}

function releasePartitionMatchesRequest(
  partition: Readonly<{ packageId: string; version: string }>,
  input: ReleaseInput,
): boolean {
  return partition.packageId === input.packageId
    && partition.version === input.version;
}

function latestPackageMatchesRequest(
  detail: PublicPackageDetail,
  input: PackageInput,
): boolean {
  return detail.packageId === input.packageId
    && (
      detail.latestRelease === null
      || (
        detail.latestRelease.availability === 'available'
        && detail.latestRelease.artifact.downloadUrl === registryArtifactDownloadApiPath(
          detail.packageId,
          detail.latestRelease.version,
        )
      )
    );
}

function rawReadmeHeaders(byteLength: number, environment: WorkshopEnvironment, packageId: string): Headers {
  return new Headers({
    ...publicRegistryReadHeaders(environment, [{ kind: 'package', packageId }]),
    'Content-Disposition': 'inline; filename="README.md"',
    'Content-Length': String(byteLength),
    'Content-Security-Policy': "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox",
    'Content-Type': 'text/markdown; charset=utf-8',
    'Referrer-Policy': 'no-referrer',
  });
}

export function createWorkshopRegistryHttpHandlers(
  dependencies: Dependencies,
) {
  /** Applies the shared zone, route-parameter, and GET gates in their observable order. */
  function readRequest<Input>(
    request: Request,
    params: Promise<DynamicParameters>,
    schema: z.ZodType<Input>,
    acceptsQuery: (request: Request) => boolean = hasNoQueryParameters,
  ): Effect.Effect<Input | Response> {
    if (dependencies.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return Effect.succeed(workshopRegistryHttpError('NOT_FOUND'));
    }
    return Effect.map(readWorkshopRouteParameters(params, schema), (input) => {
      if (!input) return workshopRegistryHttpError('NOT_FOUND');
      if (request.method !== 'GET' || !acceptsQuery(request)) {
        return workshopRegistryHttpError('INVALID_REQUEST');
      }
      return input;
    });
  }

  function readQuery<Query>(
    request: Request,
    parse: (request: Request) => Query | null,
  ): Query | Response {
    if (dependencies.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return workshopRegistryHttpError('NOT_FOUND');
    }
    if (request.method !== 'GET') return workshopRegistryHttpError('INVALID_REQUEST');
    return parse(request) ?? workshopRegistryHttpError('INVALID_REQUEST');
  }

  function respond(
    request: Request,
    operation: string,
    read: () => Promise<Response>,
  ): Promise<Response> {
    return runPromise(portStep(() => respondWorkshopRoute('registry', portStep(read), {
        request,
        subsystem: 'registry',
        operation,
        project: projectWorkshopRegistryHttpError,
      })));
  }

  function json<Data>(
    encoded: EncodedWorkshopBrowserJson<Readonly<{ data: Data }>>,
    scopes: readonly RegistryPublicCacheScope[],
  ): Response {
    return workshopEncodedBrowserJsonResponse(encoded, {
      headers: publicRegistryReadHeaders(dependencies.environment, scopes),
    });
  }

  /** Encodes the current Envelope once and rejects data that escaped the requested scope. */
  function encode<Version extends number, Data>(
    schema: z.ZodType<Readonly<{ schemaVersion: Version; data: Data }>>,
    schemaVersion: Version,
    data: Data,
    scope?: Readonly<{ matches: (data: Data) => boolean; mismatch: string }>,
  ): EncodedWorkshopBrowserJson<Readonly<{ schemaVersion: Version; data: Data }>> {
    const value = { schemaVersion, data };
    const encoded = dependencies.validatedProjections
      ? encodeValidatedWorkshopBrowserJson(value) : encodeWorkshopBrowserJson(schema, value);
    if (scope && !scope.matches(encoded.value.data)) throw new TypeError(scope.mismatch);
    return encoded;
  }

  function listPackages(request: Request): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const query = readQuery(request, parseWorkshopRegistryPackageListQuery);
      if (query instanceof Response) return query;
      return yield* portStep(() => respond(request, 'list_packages', () => runPromise(Effect.gen(function* () {
    return json(encode(
        packageListResponseEnvelopeSchemaV1,
        WorkshopRegistryPackageListResponseSchemaVersion,
        (yield* portStep(() => dependencies.getRequestService().listPackages(query))),
      ), [{ kind: 'directory' }]);
  }))));
    }));
  }

  function getLatestPackage(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const input = yield* readRequest(request, params, packageParametersSchema);
      if (input instanceof Response) return input;
      return yield* portStep(() => respond(request, 'get_latest_package', () => runPromise(Effect.gen(function* () {
        const encoded = encode(
          packageDetailResponseCodec.currentSchema,
          packageDetailResponseCodec.schemaVersion,
          (yield* portStep(() => dependencies.getRequestService().getLatestPackage(input))),
          {
            matches: (data) => latestPackageMatchesRequest(data, input),
            mismatch: 'Registry package detail does not match the request',
          },
        );
        const scopes: RegistryPublicCacheScope[] = [
          { kind: 'package', packageId: input.packageId },
          { kind: 'package-summary', packageId: input.packageId },
        ];
        if (encoded.value.data.publisher !== null) {
          scopes.push({ kind: 'publisher-profile', publisherId: encoded.value.data.publisher.publisherId });
        }
        return json(encoded, scopes);
      }))));
    }));
  }

  function getReleaseHistory(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const input = yield* readRequest(request, params, packageParametersSchema);
      if (input instanceof Response) return input;
      return yield* portStep(() => respond(request, 'get_release_history', () => runPromise(Effect.gen(function* () {
    return json(encode(
        releaseHistoryResponseCodec.currentSchema,
        releaseHistoryResponseCodec.schemaVersion,
        (yield* portStep(() => dependencies.getRequestService().getReleaseHistory(input))),
        {
          matches: (data) => data.packageId === input.packageId,
          mismatch: 'Registry release history does not match the request',
        },
      ), [
        { kind: 'package', packageId: input.packageId },
        { kind: 'package-history', packageId: input.packageId },
      ]);
  }))));
    }));
  }

  function getExactRelease(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const input = yield* readRequest(request, params, releaseParametersSchema);
      if (input instanceof Response) return input;
      return yield* portStep(() => respond(request, 'get_exact_release', () => runPromise(Effect.gen(function* () {
    return json(encode(
        exactReleaseDetailResponseCodec.currentSchema,
        exactReleaseDetailResponseCodec.schemaVersion,
        (yield* portStep(() => dependencies.getRequestService().getExactRelease(input))),
        {
          matches: (data) => exactReleaseMatchesRequest(data, input),
          mismatch: 'Registry release detail does not match the request',
        },
      ), [
        { kind: 'package', packageId: input.packageId },
        { kind: 'release-availability', packageId: input.packageId, version: input.version },
      ]);
  }))));
    }));
  }

  function getReleaseReadme(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const input = yield* readRequest(request, params, releaseParametersSchema);
      if (input instanceof Response) return input;
      return yield* portStep(() => respond(request, 'get_release_readme', () => runPromise(Effect.gen(function* () {
    return json(encode(
        releaseReadmeResponseEnvelopeSchemaV1,
        WorkshopRegistryProtocolSchemaVersion,
        (yield* portStep(() => dependencies.getRequestService().getReleaseReadme(input))),
        {
          matches: (data) => releasePartitionMatchesRequest(data, input)
            && data.rawUrl === registryReleaseReadmeRawApiPath(input.packageId, input.version),
          mismatch: 'Registry README preview does not match the request',
        },
      ), [{ kind: 'package', packageId: input.packageId }]);
  }))));
    }));
  }

  function getReleaseReadmeRaw(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const input = yield* readRequest(request, params, releaseParametersSchema);
      if (input instanceof Response) return input;
      return yield* portStep(() => respond(request, 'get_release_readme_raw', () => runPromise(Effect.gen(function* () {
        const source = yield* portStep(() => dependencies.getRequestService().getReleaseReadmeSource(input));
        if (!releasePartitionMatchesRequest(source, input)) {
          return yield* Effect.fail(new TypeError('Registry raw README does not match the request'));
        }
        if (source.readme === null) return workshopRegistryHttpError('NOT_FOUND');
        const byteLength = Buffer.byteLength(source.readme, 'utf8');
        return new Response(source.readme, { headers: rawReadmeHeaders(byteLength, dependencies.environment, input.packageId) });
      }))));
    }));
  }

  function getReleaseEntries(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const input = yield* readRequest(request, params, releaseParametersSchema);
      if (input instanceof Response) return input;
      return yield* portStep(() => respond(request, 'get_release_entries', () => runPromise(Effect.gen(function* () {
    return json(encode(
        releaseEntriesResponseCodec.currentSchema,
        releaseEntriesResponseCodec.schemaVersion,
        (yield* portStep(() => dependencies.getRequestService().getReleaseEntries(input))),
        {
          matches: (data) => releasePartitionMatchesRequest(data, input),
          mismatch: 'Registry release entries do not match the request',
        },
      ), [{ kind: 'package', packageId: input.packageId }]);
  }))));
    }));
  }

  function getReleaseAssets(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const input = yield* readRequest(request, params, releaseParametersSchema);
      if (input instanceof Response) return input;
      return yield* portStep(() => respond(request, 'get_release_assets', () => runPromise(Effect.gen(function* () {
    return json(encode(
        releaseAssetsResponseEnvelopeSchemaV1,
        WorkshopRegistryProtocolSchemaVersion,
        (yield* portStep(() => dependencies.getRequestService().getReleaseAssets(input))),
        {
          matches: (data) => releasePartitionMatchesRequest(data, input),
          mismatch: 'Registry release assets do not match the request',
        },
      ), [{ kind: 'package', packageId: input.packageId }]);
  }))));
    }));
  }

  function getReleaseRelations(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const input = yield* readRequest(request, params, releaseParametersSchema);
      if (input instanceof Response) return input;
      return yield* portStep(() => respond(request, 'get_release_relations', () => runPromise(Effect.gen(function* () {
    return json(encode(
        releaseRelationsResponseCodec.currentSchema,
        releaseRelationsResponseCodec.schemaVersion,
        (yield* portStep(() => dependencies.getRequestService().getReleaseRelations(input))),
        {
          matches: (data) => releasePartitionMatchesRequest(data, input) && (
            data.availability === 'yanked'
              ? data.completeArtifactUrl === null
              : data.completeArtifactUrl === registryArtifactDownloadApiPath(input.packageId, input.version)
          ),
          mismatch: 'Registry release relations do not match the request',
        },
      ), [
        { kind: 'package', packageId: input.packageId },
        { kind: 'release-availability', packageId: input.packageId, version: input.version },
      ]);
  }))));
    }));
  }

  function getPublisher(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const input = yield* readRequest(request, params, publisherParametersSchema);
      if (input instanceof Response) return input;
      return yield* portStep(() => respond(request, 'get_publisher', () => runPromise(Effect.gen(function* () {
    return json(encode(
        publisherDetailResponseEnvelopeSchemaV1,
        WorkshopRegistryProtocolSchemaVersion,
        (yield* portStep(() => dependencies.getRequestService().getPublisher(input))),
        {
          matches: (data) => data.publisherId === input.publisherId,
          mismatch: 'Registry publisher detail does not match the request',
        },
      ), [{ kind: 'publisher-profile', publisherId: input.publisherId }]);
  }))));
    }));
  }

  function listPublisherPackages(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const input = yield* readRequest(request, params, publisherParametersSchema, () => true);
      if (input instanceof Response) return input;
      const query = parseWorkshopRegistryPublisherPackageListQuery(request);
      if (!query) return workshopRegistryHttpError('INVALID_REQUEST');
      return yield* portStep(() => respond(request, 'list_publisher_packages', () => runPromise(Effect.gen(function* () {
    return json(encode(
        packageListResponseEnvelopeSchemaV1,
        WorkshopRegistryPackageListResponseSchemaVersion,
        (yield* portStep(() => dependencies.getRequestService().listPublisherPackages(input.publisherId, query))),
        {
          matches: (data) => data.items.every((item) => (
            item.type === 'mod' && item.publisher.publisherId === input.publisherId
          )),
          mismatch: 'Registry publisher package list escaped its scope',
        },
      ), [
        { kind: 'publisher-profile', publisherId: input.publisherId },
        { kind: 'publisher-packages', publisherId: input.publisherId },
      ]);
  }))));
    }));
  }

  function listTargets(request: Request): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const query = readQuery(request, parseWorkshopRegistryTargetsQuery);
      if (query instanceof Response) return query;
      return yield* portStep(() => respond(request, 'list_targets', () => runPromise(Effect.gen(function* () {
    return json(encode(
        registryTargetsResponseEnvelopeSchema,
        registryTargetsResponseEnvelopeSchema.shape.schemaVersion.value,
        (yield* portStep(() => dependencies.getRequestService().listTargets(query))),
      ), [{ kind: 'targets' }]);
  }))));
    }));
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
  });
}
