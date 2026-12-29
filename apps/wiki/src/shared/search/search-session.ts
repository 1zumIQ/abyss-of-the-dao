import type { CatalogSearchSource } from './search-source';

/**
 * The search resources one page render pinned for a Dataset. The server
 * supplies it with the page, so the browser never derives a revision itself:
 * `sourceVersion` names whose resources they are, `searchRevision` verifies
 * the manifest and keys the browser's providers, and `token` locates the
 * manifest. A builtin artifact uses its own digest from that manifest and
 * sends the token separately to resolve it without the current pointer.
 */
export type CatalogSearchSession = Readonly<{
  sourceVersion: CatalogSearchSource;
  searchRevision: `sha256:${string}`;
  /** 64 lowercase hex digits. */
  token: string;
}>;
