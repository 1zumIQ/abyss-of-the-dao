import 'server-only';

import { notFound } from 'next/navigation';
import {
  DEFAULT_VERSION_KEY,
  normalizeVersionKey,
  type VersionKey,
} from '@daoyuan/content/versioning';
import { builtinWikiDatasetId } from '@daoyuan/content/wiki-dataset/identity';
import type { WikiDatasetReader } from '@daoyuan/data/dataset-reader';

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
  async function list(): Promise<readonly VersionKey[]> {
    return listedVersionKeys(await reader.catalog());
  }

  async function requireListed(version: VersionKey): Promise<VersionKey> {
    const dataset = await (await reader.catalog()).dataset(builtinWikiDatasetId(version));
    if (dataset === null) notFound();
    return version;
  }

  return Object.freeze({
    list,
    async require(rawVersion: unknown): Promise<VersionKey> {
      const version = normalizeVersionKey(rawVersion);
      if (!version) notFoundOutsideRouteDomain();
      return requireListed(version);
    },
    async ofStaticRoute(rawVersion: unknown): Promise<VersionKey | null> {
      const version = normalizeVersionKey(rawVersion);
      return version ? requireListed(version) : null;
    },
    async landing(preferred: unknown): Promise<VersionKey> {
      const published = await list();
      const version = normalizeVersionKey(preferred);
      if (version && published.includes(version)) return version;
      if (published.includes(DEFAULT_VERSION_KEY)) return DEFAULT_VERSION_KEY;
      return published.at(-1) ?? DEFAULT_VERSION_KEY;
    },
  });
}
