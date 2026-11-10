import type { VersionKey } from '@daoyuan/content/versioning';

/**
 * The search resources one page render pinned for a version. The server
 * supplies it with the page, so the browser never derives a revision itself:
 * `searchRevision` verifies the manifest and keys the browser's providers,
 * and `token` is the URL segment that names the resources, which the server
 * resolves without its current pointer.
 */
export type CatalogSearchSession = Readonly<{
  sourceVersion: VersionKey;
  searchRevision: `sha256:${string}`;
  /** 64 lowercase hex digits. */
  token: string;
}>;
