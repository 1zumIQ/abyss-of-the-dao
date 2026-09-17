const DOCUMENT_SHUFFLE_SEED = Symbol.for('daoyuan.document.shuffle-seed');

/** One uint32 mixer for every stable-random surface, so Gallery and Workshop
 * cannot drift into two slightly different scoring functions. */
export function mixUint32(value: number): number {
  let mixed = value >>> 0;
  mixed = Math.imul(mixed ^ (mixed >>> 16), 0x45d9f3b);
  mixed = Math.imul(mixed ^ (mixed >>> 16), 0x45d9f3b);
  return (mixed ^ (mixed >>> 16)) >>> 0;
}

function isUint32(value: unknown): value is number {
  return typeof value === 'number'
    && Number.isInteger(value)
    && value >= 0
    && value <= 0xffff_ffff;
}

/**
 * One seed per document. Re-renders, order switches, client-route remounts and
 * Fast Refresh module copies read the same value, while a reload or a new tab
 * gets a different one. Browser storage is deliberately not used, because it
 * would survive both.
 */
export function getOrCreateDocumentShuffleSeed(
  documentScope: object,
  createSeed: () => number,
): number {
  const existingSeed: unknown = Reflect.get(documentScope, DOCUMENT_SHUFFLE_SEED);
  if (isUint32(existingSeed)) return existingSeed;

  const seed = createSeed() >>> 0;
  Object.defineProperty(documentScope, DOCUMENT_SHUFFLE_SEED, {
    configurable: false,
    enumerable: false,
    value: seed,
    writable: false,
  });
  return seed;
}
