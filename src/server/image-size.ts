import 'server-only';

import { cache } from 'react';

export type ImageSize = {
  width: number;
  height: number;
};

const IMAGE_SIZE_REVALIDATE_SECONDS = 60 * 60 * 24 * 30;
const IMAGE_SIZE_RANGE_HEADER = 'bytes=0-65535';

function readUint24LittleEndian(bytes: Uint8Array, offset: number): number {
  return bytes[offset] + (bytes[offset + 1] << 8) + (bytes[offset + 2] << 16);
}

function isValidImageSize(width: number, height: number): boolean {
  return Number.isSafeInteger(width) && Number.isSafeInteger(height) && width > 0 && height > 0;
}

function imageSize(width: number, height: number): ImageSize | undefined {
  return isValidImageSize(width, height) ? { width, height } : undefined;
}

function parsePngSize(bytes: Uint8Array): ImageSize | undefined {
  if (bytes.length < 24) return undefined;
  const isPng = bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a;
  const isIhdr = bytes[12] === 0x49 && bytes[13] === 0x48 && bytes[14] === 0x44 && bytes[15] === 0x52;
  if (!isPng || !isIhdr) return undefined;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return imageSize(view.getUint32(16), view.getUint32(20));
}

function parseJpegSize(bytes: Uint8Array): ImageSize | undefined {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return undefined;

  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }

    const marker = bytes[offset + 1];
    if (marker === 0xd8 || marker === 0xd9) {
      offset += 2;
      continue;
    }

    const segmentLength = (bytes[offset + 2] << 8) + bytes[offset + 3];
    if (segmentLength < 2 || offset + 2 + segmentLength > bytes.length) return undefined;

    const isStartOfFrame = (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    );
    if (isStartOfFrame) {
      const height = (bytes[offset + 5] << 8) + bytes[offset + 6];
      const width = (bytes[offset + 7] << 8) + bytes[offset + 8];
      return imageSize(width, height);
    }

    offset += 2 + segmentLength;
  }

  return undefined;
}

function parseWebpSize(bytes: Uint8Array): ImageSize | undefined {
  if (bytes.length < 30) return undefined;
  const isRiff = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
  const isWebp = bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  if (!isRiff || !isWebp) return undefined;

  const chunkType = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
  if (chunkType === 'VP8X') {
    const width = readUint24LittleEndian(bytes, 24) + 1;
    const height = readUint24LittleEndian(bytes, 27) + 1;
    return imageSize(width, height);
  }

  if (chunkType === 'VP8 ' && bytes.length >= 30) {
    const width = bytes[26] + ((bytes[27] & 0x3f) << 8);
    const height = bytes[28] + ((bytes[29] & 0x3f) << 8);
    return imageSize(width, height);
  }

  if (chunkType === 'VP8L' && bytes.length >= 25) {
    const bits = bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return imageSize(width, height);
  }

  return undefined;
}

export function parseImageSize(bytes: Uint8Array): ImageSize | undefined {
  return parsePngSize(bytes) ?? parseJpegSize(bytes) ?? parseWebpSize(bytes);
}

export async function resolveImageSize(imageUrl: string | undefined): Promise<ImageSize | undefined> {
  if (!imageUrl) return undefined;

  let url: URL;
  try {
    url = new URL(imageUrl);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;

  try {
    const response = await fetch(url.toString(), {
      headers: { range: IMAGE_SIZE_RANGE_HEADER },
      next: { revalidate: IMAGE_SIZE_REVALIDATE_SECONDS },
    });
    if (!response.ok) return undefined;

    const bytes = new Uint8Array(await response.arrayBuffer());
    return parseImageSize(bytes);
  } catch {
    return undefined;
  }
}

export const resolveCachedImageSize = cache(resolveImageSize);
