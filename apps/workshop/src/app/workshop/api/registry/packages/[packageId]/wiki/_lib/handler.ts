import 'server-only';

import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';

import {
  wikiPackagePublicationEnvelopeSchemaV1,
  wikiPackagePublicationApiPath,
  type WikiPackagePublication,
} from '@/app/workshop/_lib/wiki-package-publication';
import {
  projectWorkshopRegistryHttpError,
  workshopRegistryHttpError,
} from '@/app/workshop/api/registry/_lib/http';
import { createWorkshopProviderCacheHeaders } from '#workshop/provider/cache-headers';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

/**
 * How long a shared copy of this answer may trail a publication. The Wiki
 * refreshes its own pages when the catalog pointer advances; a package page
 * that links to them tolerates this short delay.
 */
const WIKI_PACKAGE_PUBLICATION_SHARED_MAX_AGE_SECONDS = 60;

type DynamicParameters = Readonly<Record<string, string>>;

type PublishedEntry = Omit<WikiPackagePublication['entries'][number], 'contentVersions'>
  & Readonly<{ releaseId: string }>;

export function createWikiPackagePublicationHttpHandler(options: Readonly<{
  environment: Readonly<Record<string, string | undefined>>;
  /** Null when the Wiki does not list the package's Dataset. */
  readPublished: (packageId: string) => Promise<Readonly<{ entries: readonly PublishedEntry[] }> | null>;
  /**
   * By entry, the release versions that hold the same content of the entry
   * as the release its document was written from.
   */
  readContentVersions: (
    sources: readonly Readonly<{ entryId: string; releaseId: string }>[],
  ) => Promise<ReadonlyMap<string, readonly string[]>>;
}>) {
  return function getWikiPackagePublication(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      if (!isWorkshopZoneEnabled(options.environment)) {
        return workshopRegistryHttpError('NOT_FOUND');
      }
      const rawParams = yield* portStep(() => params).pipe(
        // Unreadable route parameters answer like unknown ones: the package is not found.
        Effect.orElseSucceed(() => null),
      );
      if (rawParams === null) return workshopRegistryHttpError('NOT_FOUND');
      const packageId = packageIdSchemaV1.safeParse(rawParams.packageId);
      if (!packageId.success) return workshopRegistryHttpError('NOT_FOUND');
      const url = new URL(request.url);
      if (
        request.method !== 'GET'
        || url.pathname !== wikiPackagePublicationApiPath(packageId.data)
        || url.search !== ''
        || url.hash !== ''
      ) return workshopRegistryHttpError('INVALID_REQUEST');
      return yield* portStep(() => respondWorkshopRoute('registry', Effect.gen(function* () {
        const published = yield* portStep(() => options.readPublished(packageId.data));
        const entries = published?.entries ?? [];
        const contentVersions = yield* portStep(() => options.readContentVersions(entries));
        return workshopBrowserJsonResponse(
          wikiPackagePublicationEnvelopeSchemaV1,
          {
            schemaVersion: 1,
            data: {
              packageId: packageId.data,
              published: published !== null,
              entries: entries.map(({ entryId, kind, version }) => ({
                entryId,
                kind,
                version,
                contentVersions: [...new Set([version, ...contentVersions.get(entryId) ?? []])],
              })),
            },
          },
          {
            status: 200,
            headers: {
              'Cache-Control': 'public, max-age=0, must-revalidate',
              ...createWorkshopProviderCacheHeaders(
                `public, s-maxage=${WIKI_PACKAGE_PUBLICATION_SHARED_MAX_AGE_SECONDS}`,
              ),
            },
          },
        );
      }), {
        request,
        subsystem: 'registry',
        operation: 'get_wiki_package_publication',
        project: projectWorkshopRegistryHttpError,
      }));
    }));
  };
}
