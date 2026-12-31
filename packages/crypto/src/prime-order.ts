type Ed25519 = typeof import('@noble/curves/ed25519.js').ed25519;

/**
 * Whether `encoded` is a canonical encoding of a prime-order Ed25519 point,
 * the only keys and signature commitments DaoYuan accepts. The caller loads
 * the library on demand and passes it in.
 */
export function isPrimeOrderPoint(ed25519: Ed25519, encoded: Uint8Array): boolean {
  let point;
  try {
    point = ed25519.Point.fromBytes(encoded, false);
  } catch {
    // The library throws for every encoding that is not a canonical point.
    return false;
  }
  return !point.isSmallOrder() && point.isTorsionFree();
}
