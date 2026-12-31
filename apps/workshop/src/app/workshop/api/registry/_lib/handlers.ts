import 'server-only';

import * as z from 'zod';

import { readWorkshopRouteParameters } from '@/app/workshop/api/_lib/http';
import { publisherIdSchema } from '@daoyuan/domain/mod-content/manifest';
import {
  WorkshopRegistryProtocolSchemaVersion,
  WorkshopRegistryPackageListResponseSchemaVersion,
  exactReleaseDetailResponseCodec,
  packageDetailResponseCodec,
  publicReleaseArtifactUrl,
  registryTargetsResponseEnvelopeSchema,
  releaseEntriesResponseCodec,
  releaseHistoryResponseCodec,
  releaseRelationsResponseCodec,
  type PublicExactReleaseDetail,
  type PublicPackageDetail,
} from '@daoyuan/registry/domain/contracts';
import { readReleaseBrowseView, releaseBrowseViewMatches } from '@daoyuan/registry/domain/release-browse';
import { InvalidReleaseBrowseRequest } from '@daoyuan/registry/domain/release-document-presentation';
import type { MaterializedRegistryPublicReader } from '@daoyuan/registry/server/materialized/public-reader';
import {
  registryReleaseReadmeRawApiPath,
} from '@daoyuan/registry/domain/routes';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import {
  encodeValidatedWorkshopBrowserJson,
  workshopEncodedBrowserJsonResponse,
  type EncodedWorkshopBrowserJson,
} from '@daoyuan/workshop-client/server/browser-json';

import { publicRegistryReadHeaders, releaseAvailabilityScopes } from '@/platform/registry/public-cache-policy';
import type { RegistryPublicCacheScope } from '@daoyuan/registry/domain/public-cache-policy';

import {
  projectWorkshopRegistryHttpError,
  releaseParametersSchema,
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
import { hasNoQueryParameters } from '@daoyuan/http/request-body';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

type DynamicParameters = Readonly<Record<string, string>>;
type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

const packageParametersSchema = z.strictObject({
  packageId: packageIdSchemaV1,
});
const publisherParametersSchema = z.strictObject({
  publisherId: publisherIdSchema,
});

type PackageInput = z.infer<typeof packageParametersSchema>;
type ReleaseInput = z.infer<typeof releaseParametersSchema>;

export type WorkshopRegistryRouteService = MaterializedRegistryPublicReader;

type Dependencies = Readonly<{
  environment: WorkshopEnvironment;
  getRequestService: () => WorkshopRegistryRouteService;
}>;

function exactReleaseMatchesRequest(
  release: PublicExactReleaseDetail,
  input: ReleaseInput,
): boolean {
  return release.packageId === input.packageId
    && release.version === input.version
    && release.artifact.downloadUrl === publicReleaseArtifactUrl(release);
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
        && detail.latestRelease.packageId === detail.packageId
        && detail.latestRelease.artifact.downloadUrl === publicReleaseArtifactUrl(detail.latestRelease)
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
  ): Effect.Effect<Input | Response, unknown> {
    if (!isWorkshopZoneEnabled(dependencies.environment)) {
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
    if (!isWorkshopZoneEnabled(dependencies.environment)) {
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

  /**
   * Encodes the current Envelope around a projection the materialized reader
   * validated at its owning schema, and rejects one that escaped the
   * requested scope.
   */
  function encode<Version extends number, Data>(
    schemaVersion: Version,
    data: Data,
    scope?: Readonly<{ matches: (data: Data) => boolean; mismatch: string }>,
  ): EncodedWorkshopBrowserJson<Readonly<{ schemaVersion: Version; data: Data }>> {
    if (scope && !scope.matches(data)) throw new TypeError(scope.mismatch);
    return encodeValidatedWorkshopBrowserJson({ schemaVersion, data });
  }

  function listPackages(request: Request): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const query = readQuery(request, parseWorkshopRegistryPackageListQuery);
      if (query instanceof Response) return query;
      return yield* portStep(() => respond(request, 'list_packages', () => runPromise(Effect.gen(function* () {
    return json(encode(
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
        exactReleaseDetailResponseCodec.schemaVersion,
        (yield* portStep(() => dependencies.getRequestService().getExactRelease(input))),
        {
          matches: (data) => exactReleaseMatchesRequest(data, input),
          mismatch: 'Registry release detail does not match the request',
        },
      ), releaseAvailabilityScopes(input));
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

  function getReleaseBrowse(request: Request, params: Promise<DynamicParameters>): Promise<Response> {
    return respondWorkshopRoute('registry', Effect.gen(function* () {
      const input = yield* readRequest(request, params, releaseParametersSchema, () => true);
      if (input instanceof Response) return input;
      const view = readReleaseBrowseView(new URL(request.url), input);
      if (!view) return workshopRegistryHttpError('INVALID_REQUEST');
      const result = yield* portStep(() => dependencies.getRequestService().getReleaseBrowse(input, view)).pipe(
        Effect.catchIf((cause) => cause instanceof InvalidReleaseBrowseRequest,
          () => Effect.succeed(workshopRegistryHttpError('INVALID_REQUEST'))),
      );
      if (result instanceof Response) return result;
      if (!result) return workshopRegistryHttpError('NOT_FOUND');
      if (!releasePartitionMatchesRequest(result.data, input) || !releaseBrowseViewMatches(result.data, view, result.data.view)) {
        throw new TypeError('Registry release view does not match the request');
      }
      return json(encodeValidatedWorkshopBrowserJson(result), releaseAvailabilityScopes(input));
    }), { request, subsystem: 'registry', operation: 'read_release_content', project: projectWorkshopRegistryHttpError });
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
        releaseRelationsResponseCodec.schemaVersion,
        (yield* portStep(() => dependencies.getRequestService().getReleaseRelations(input))),
        {
          matches: (data) => releasePartitionMatchesRequest(data, input)
            && data.completeArtifactUrl === publicReleaseArtifactUrl(data),
          mismatch: 'Registry release relations do not match the request',
        },
      ), releaseAvailabilityScopes(input));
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
    getReleaseBrowse,
    getReleaseEntries,
    getReleaseAssets,
    getReleaseRelations,
    getPublisher,
    listPublisherPackages,
    listTargets,
  });
}
