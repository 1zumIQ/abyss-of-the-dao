import { describe, expect, it } from 'vitest';

import {
  assertWorkshopWebpContainer,
  stripWorkshopWebpMetadata,
  WorkshopWebpProfileError,
} from './webp-profile';

type Chunk = readonly [fourCC: string | readonly number[], payload: readonly number[]];

const ALPHA = 0x10;
const EXIF = 0x08;
const XMP = 0x04;
const ANIMATION = 0x02;

/** A RIFF WebP container of the given chunks, each padded to an even length per the RIFF rules. */
function webp(...chunks: readonly Chunk[]): Uint8Array {
  const body = chunks.flatMap(([fourCC, payload]) => [
    ...(typeof fourCC === 'string' ? Array.from(fourCC, (c) => c.charCodeAt(0)) : fourCC),
    ...uint32(payload.length),
    ...payload,
    ...(payload.length % 2 === 1 ? [0] : []),
  ]);
  return Uint8Array.from([
    ...Array.from('RIFF', (c) => c.charCodeAt(0)),
    ...uint32(4 + body.length),
    ...Array.from('WEBP', (c) => c.charCodeAt(0)),
    ...body,
  ]);
}

function uint32(value: number): number[] {
  return [value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, value >>> 24];
}

/** A VP8X header for an 8 × 10 canvas with the given feature flags. */
function vp8x(flags: number): Chunk {
  return ['VP8X', [flags, 0, 0, 0, 7, 0, 0, 9, 0, 0]];
}

const lossless: Chunk = ['VP8L', [0x2f, 7, 0x40, 2, 0x10]];
const lossy: Chunk = ['VP8 ', [0x10, 2, 0, 0x9d, 1, 0x2a, 8, 0, 10, 0]];
const exif: Chunk = ['EXIF', Array.from('II*\0copyright', (c) => c.charCodeAt(0))];
const xmp: Chunk = ['XMP ', Array.from('<x:xmpmeta/>', (c) => c.charCodeAt(0))];

function profileFailure(
  bytes: Uint8Array,
  options: Readonly<{ lossless: boolean }> = { lossless: true },
): unknown {
  try {
    assertWorkshopWebpContainer(bytes, options);
  } catch (error) {
    return error;
  }
  throw new Error('Expected the WebP profile check to fail');
}

describe('Workshop WebP container profile', () => {
  it.each([
    ['a simple lossless image', webp(lossless)],
    ['an extended lossless image with alpha', webp(vp8x(ALPHA), lossless)],
  ])('accepts %s as a lossless Workshop WebP', (_name, bytes) => {
    expect(() => assertWorkshopWebpContainer(bytes, { lossless: true })).not.toThrow();
  });

  it('accepts a lossy payload where the profile allows one', () => {
    expect(() => assertWorkshopWebpContainer(webp(lossy), { lossless: false })).not.toThrow();
  });

  it.each([
    ['container_length', webp(lossless).subarray(0, 20), []],
    ['chunk_boundary', (() => {
      const bytes = webp(lossless);
      bytes.set(uint32(100), 16);
      return bytes;
    })(), ['VP8L']],
    ['chunk_boundary', (() => {
      const bytes = Uint8Array.from([...webp(lossless), 0, 0]);
      bytes.set(uint32(bytes.length - 8), 4);
      return bytes;
    })(), ['VP8L']],
    ['animation', webp(vp8x(ANIMATION), ['ANIM', [0, 0, 0, 0, 0, 0]], lossless), ['VP8X', 'ANIM', 'VP8L']],
    ['metadata', webp(vp8x(0x20), ['ICCP', [0, 0, 0, 0]], lossless), ['VP8X', 'ICCP', 'VP8L']],
    ['metadata', webp(vp8x(EXIF), lossless, exif), ['VP8X', 'VP8L', 'EXIF']],
    ['payload_count', webp(lossless, lossless), ['VP8L', 'VP8L']],
    ['lossy_payload', webp(lossy), ['VP8']],
  ])('reports a %s violation with the chunks it found', (violation, bytes, chunks) => {
    const failure = profileFailure(bytes);

    expect(failure).toBeInstanceOf(WorkshopWebpProfileError);
    expect(failure).toMatchObject({ violation, chunks });
  });

  it('names a non-alphanumeric chunk identifier by its hex bytes', () => {
    const failure = profileFailure(webp([[0x00, 0xff, 0x61, 0x20], [1, 2]]));

    expect(failure).toMatchObject({ violation: 'payload_count', chunks: ['0x00ff6120'] });
  });
});

describe('Workshop WebP metadata removal', () => {
  it('drops EXIF and XMP chunks and their flags while keeping the image chunks', () => {
    const stripped = stripWorkshopWebpMetadata(
      webp(vp8x(ALPHA | EXIF | XMP), lossless, exif, xmp),
    );

    expect(stripped).toEqual(webp(vp8x(ALPHA), lossless));
    expect(() => assertWorkshopWebpContainer(stripped, { lossless: true })).not.toThrow();
  });

  it('keeps an ICC profile, which the profile still rejects', () => {
    const withIcc = webp(vp8x(0x20 | EXIF), ['ICCP', [0, 0, 0, 0]], lossless, exif);

    expect(profileFailure(stripWorkshopWebpMetadata(withIcc))).toMatchObject({
      violation: 'metadata',
      chunks: ['VP8X', 'ICCP', 'VP8L'],
    });
  });

  it.each([
    ['a lossy payload', webp(vp8x(EXIF), lossy, exif), 'lossy_payload'],
    ['a malformed container', webp(lossless, exif).subarray(0, 30), 'container_length'],
  ])('leaves %s for the profile check to reject', (_name, bytes, violation) => {
    expect(profileFailure(stripWorkshopWebpMetadata(bytes))).toMatchObject({ violation });
  });
});
