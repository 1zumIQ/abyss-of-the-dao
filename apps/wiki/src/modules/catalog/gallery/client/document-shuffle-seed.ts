const DOCUMENT_SHUFFLE_SEED = Symbol.for('daoyuan.gallery.shuffle-seed');

function isUint32(value: unknown): value is number {
  return typeof value === 'number'
    && Number.isInteger(value)
    && value >= 0
    && value <= 0xffff_ffff;
}

/**
 * Stores the discovery seed on the browser document's global object.
 *
 * A module-scoped value can be recreated by client-route remounts or Fast
 * Refresh. The document object, by contrast, lives for exactly the lifecycle we
 * want: stable within the current document and fresh after a reload/new tab.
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
