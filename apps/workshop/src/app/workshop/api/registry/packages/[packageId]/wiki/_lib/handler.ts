import 'server-only';

import * as z from 'zod';

import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';

import {
  wikiPackagePublicationEnvelopeSchemaV1,
  wikiPackagePublicationApiPath,
  type WikiPackagePublication,
} from '@daoyuan/domain/wiki-package-publication';
import {
  projectWorkshopRegistryHttpError,
  workshopRegistryHttpError,
} from '@/app/workshop/api/registry/_lib/http';
import { createWorkshopProviderCacheHeaders } from '#workshop/provider/cache-headers';
import { readWorkshopRouteParameters } from '@/app/workshop/api/_lib/http';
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

const packageParametersSchema = z.object({ packageId: packageIdSchemaV1 });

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
    params: Promise<unknown>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      if (!isWorkshopZoneEnabled(options.environment)) {
        return workshopRegistryHttpError('NOT_FOUND');
      }
      return yield* portStep(() => respondWorkshopRoute('registry', Effect.gen(function* () {
        const parameters = yield* readWorkshopRouteParameters(params, packageParametersSchema);
        if (parameters === null) return workshopRegistryHttpError('NOT_FOUND');
        const { packageId } = parameters;
        const url = new URL(request.url);
        if (
          request.method !== 'GET'
          || url.pathname !== wikiPackagePublicationApiPath(packageId)
          || url.search !== ''
          || url.hash !== ''
        ) return workshopRegistryHttpError('INVALID_REQUEST');
        const published = yield* portStep(() => options.readPublished(packageId));
        const entries = published?.entries ?? [];
        const contentVersions = yield* portStep(() => options.readContentVersions(entries));
        return workshopBrowserJsonResponse(
          wikiPackagePublicationEnvelopeSchemaV1,
          {
            schemaVersion: 1,
            data: {
              packageId,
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
              // The Terms Widget reads this public projection from the Tavern origin.
              'Access-Control-Allow-Origin': '*',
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
