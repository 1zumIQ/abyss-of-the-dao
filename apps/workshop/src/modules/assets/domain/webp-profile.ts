function ascii(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + 4));
}

/**
 * Verifies the container-level invariants shared by every Workshop WebP.
 * Persistence consumers independently own any required full pixel decode.
 */
export function assertWorkshopWebpContainer(
  bytes: Uint8Array,
  options: Readonly<{ lossless: boolean }>,
): void {
  if (
    bytes.byteLength < 12
    || ascii(bytes, 0) !== 'RIFF'
    || ascii(bytes, 8) !== 'WEBP'
    || new DataView(bytes.buffer, bytes.byteOffset + 4, 4).getUint32(0, true) + 8
      !== bytes.byteLength
  ) {
    throw new TypeError('WebP container length is invalid');
  }

  let animated = false;
  let metadata = false;
  let lossyPayloads = 0;
  let losslessPayloads = 0;
  let offset = 12;
  while (offset + 8 <= bytes.byteLength) {
    const kind = ascii(bytes, offset);
    const length = new DataView(
      bytes.buffer,
      bytes.byteOffset + offset + 4,
      4,
    ).getUint32(0, true);
    const dataOffset = offset + 8;
    if (dataOffset + length > bytes.byteLength) {
      throw new TypeError('WebP chunk boundaries are invalid');
    }
    if (kind === 'ANIM' || kind === 'ANMF') animated = true;
    if (kind === 'EXIF' || kind === 'ICCP' || kind === 'XMP ') metadata = true;
    if (kind === 'VP8 ') lossyPayloads += 1;
    if (kind === 'VP8L') losslessPayloads += 1;
    if (kind === 'VP8X' && length > 0 && (bytes[dataOffset]! & 0x02) !== 0) {
      animated = true;
    }
    offset = dataOffset + length + (length % 2);
  }

  if (
    offset !== bytes.byteLength
    || animated
    || metadata
    || lossyPayloads + losslessPayloads !== 1
    || (options.lossless && losslessPayloads !== 1)
  ) {
    throw new TypeError('WebP payload does not match the Workshop profile');
  }
}
