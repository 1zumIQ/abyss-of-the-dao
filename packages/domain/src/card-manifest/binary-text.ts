/**
 * Orders CardManifest source names by unsigned UTF-16 code units.
 *
 * This is the deterministic order used by the current CardManifest v1 wire
 * contract and by RFC 8785 for JSON member names. Keep it here so builders,
 * decoders, and Registry projections cannot silently choose different Unicode
 * comparators (for example UTF-8 bytes or locale-sensitive collation).
 */
export function compareCardSourceNamesBinary(
  left: string,
  right: string,
): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}
