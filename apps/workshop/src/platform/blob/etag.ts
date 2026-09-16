import 'server-only';

/**
 * Normalizes a storage or HTTP ETag by stripping standard weak validator prefix
 * and wrapping double quotes.
 */
export function normalizeWorkshopBlobEtag(etag: string): string {
  return etag.trim().replace(/^W\//u, '').replace(/^"|"$/gu, '');
}

/**
 * Compares two ETags modulo quote wrapping, preventing false mismatches between
 * R2 metadata, internal records, and HTTP conditional validation headers.
 */
export function sameWorkshopBlobEtag(left: string, right: string): boolean {
  return normalizeWorkshopBlobEtag(left) === normalizeWorkshopBlobEtag(right);
}
