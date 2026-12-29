import 'server-only';

import { notFound } from 'next/navigation';
import {
  DEFAULT_VERSION_KEY,
  normalizeVersionKey,
  type VersionKey,
} from '@daoyuan/content/versioning';
import { builtinWikiDatasetId } from '@daoyuan/content/wiki-dataset/identity';
import type { PinnedWikiDataset, WikiDatasetReader } from '@daoyuan/data/dataset-reader';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

import { listedVersionKeys } from './listed-versions';
import { notFoundOutsideRouteDomain } from './response-cache';

/**
 * The "registered and published" rule for requests: the Wiki lists a builtin
 * version only when this deployment registers it and the request's catalog
 * lists its Dataset (`listedVersionKeys`).
 */
export type PublishedVersions = Readonly<{
  /** The published versions in registration order (oldest first). */
  list(): Promise<readonly VersionKey[]>;
  /**
   * The version a version route serves, checked above every Suspense
   * boundary so that unusable published bytes fail the response status: an
   * unregistered version is a 404 that is never stored, an unlisted one a 404
   * with the route's stored lifetime, and an unreadable pointer, catalog
   * or manifest the reader's retryable error. This resolves the request's
   * catalog and loads the version's Dataset manifest.
   */
  require(rawVersion: unknown): Promise<VersionKey>;
  /** The same admission, with the manifest pin for projections of this edition. */
  requireDataset(rawVersion: unknown): Promise<{ version: VersionKey; dataset: PinnedWikiDataset }>;
  /**
   * The same check for a layout of a route whose static params already
   * reject an unregistered version: null then. vinext renders that
   * rejection's not-found page through the route's layouts, and a layout
   * that throws there leaves a bare text response, so the layout renders its
   * children untouched.
   */
  ofStaticRoute(rawVersion: unknown): Promise<VersionKey | null>;
  /** The version a landing redirect opens: a published preference, else the default, else the newest. */
  landing(preferred: unknown): Promise<VersionKey>;
}>;

/** The rule over the request's pinned catalog. */
export function createPublishedVersions(reader: Pick<WikiDatasetReader, 'catalog'>): PublishedVersions {
  const list = Effect.fn('wiki.published-versions.list')(function* (): Effect.fn.Return<readonly VersionKey[], unknown> {
    return listedVersionKeys(yield* portStep(() => reader.catalog()));
  });

  const requireListed = Effect.fn('wiki.published-versions.require-listed')(function* (version: VersionKey) {
    const catalog = yield* portStep(() => reader.catalog());
    const dataset = yield* portStep(() => catalog.dataset(builtinWikiDatasetId(version)));
    if (dataset === null) notFound();
    return { version, dataset };
  });

  const requireDataset = Effect.fn('wiki.published-versions.require-dataset')(function* (rawVersion: unknown) {
    const version = normalizeVersionKey(rawVersion);
    if (!version) notFoundOutsideRouteDomain();
    return yield* requireListed(version);
  });

  return Object.freeze({
    list: promiseFunction(list),
    requireDataset: promiseFunction(requireDataset),
    require(rawVersion: unknown): Promise<VersionKey> {
      return runPromise(Effect.map(requireDataset(rawVersion), ({ version }) => version));
    },
    ofStaticRoute(rawVersion: unknown): Promise<VersionKey | null> {
      return runPromise(Effect.suspend(() => {
        const version = normalizeVersionKey(rawVersion);
        return version ? Effect.as(requireListed(version), version) : Effect.succeed(null);
      }));
    },
    landing(preferred: unknown): Promise<VersionKey> {
      return runPromise(Effect.gen(function* () {
        const published = yield* list();
        const version = normalizeVersionKey(preferred);
        if (version && published.includes(version)) return version;
        if (published.includes(DEFAULT_VERSION_KEY)) return DEFAULT_VERSION_KEY;
        return published.at(-1) ?? DEFAULT_VERSION_KEY;
      }));
    },
  });
}
