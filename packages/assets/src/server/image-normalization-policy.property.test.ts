import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WORKSHOP_SOURCE_IMAGE_MAX_EDGE,
  WORKSHOP_SOURCE_IMAGE_MAX_PIXELS,
  WorkshopImageError,
} from '@daoyuan/domain/assets';
import {
  WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS,
  readWorkshopImageSignature,
  requireWorkshopImageComputeTimeout,
  requireWorkshopImageDimensions,
  requireWorkshopImageInput,
} from './image-normalization-policy';

/** The published magic numbers; `undefined` is a byte the format leaves free. */
const SIGNATURES = {
  'image/jpeg': [0xff, 0xd8, 0xff],
  'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  'image/webp': [0x52, 0x49, 0x46, 0x46, undefined, undefined, undefined, undefined, 0x57, 0x45, 0x42, 0x50],
} as const;
type MediaType = keyof typeof SIGNATURES;
const MEDIA_TYPES = Object.keys(SIGNATURES) as MediaType[];

function carries(bytes: Uint8Array, type: MediaType): boolean {
  const signature = SIGNATURES[type];
  return bytes.byteLength >= signature.length
    && signature.every((byte, index) => byte === undefined || bytes[index] === byte);
}

function codeOf(run: () => unknown): string | undefined {
  try {
    run();
    return undefined;
  } catch (error) {
    if (!(error instanceof WorkshopImageError)) throw error;
    return error.code;
  }
}

describe('source image signature', () => {
  const bytesArb = fc.oneof(
    fc.uint8Array({ maxLength: 16 }),
    fc.tuple(fc.constantFrom(...MEDIA_TYPES), fc.uint8Array({ maxLength: 16 }), fc.nat(12)).map(([type, tail, cut]) => {
      const prefix = SIGNATURES[type].map((byte, index) => byte ?? tail[index] ?? 0);
      return Uint8Array.from([...prefix, ...tail]).subarray(0, prefix.length + tail.length - cut);
    }),
  );

  it('names the one format whose magic number the bytes begin with, and rejects every other input', () => {
    fc.assert(
      fc.property(bytesArb, (bytes) => {
        const matching = MEDIA_TYPES.filter((type) => carries(bytes, type));
        expect(matching.length).toBeLessThanOrEqual(1);
        if (matching.length === 1) {
          expect(readWorkshopImageSignature(bytes)).toBe(matching[0]);
        } else {
          expect(codeOf(() => readWorkshopImageSignature(bytes))).toBe('SOURCE_DECODE_FAILED');
        }
      }),
      { numRuns: 300, seed: 20261208 },
    );
  });
});

describe('source image admission', () => {
  const oversize = new Uint8Array(WORKSHOP_RAW_IMAGE_MAX_BYTES + 1);
  const DECLARED = [...MEDIA_TYPES, 'image/gif', 'IMAGE/PNG', ''] as const;
  const CONTENTS = [...MEDIA_TYPES, 'garbage'] as const;
  const SIZES = ['empty', 'small', 'limit', 'over'] as const;

  function input(content: typeof CONTENTS[number], size: typeof SIZES[number]): Uint8Array {
    const length = { empty: 0, small: 16, limit: WORKSHOP_RAW_IMAGE_MAX_BYTES, over: WORKSHOP_RAW_IMAGE_MAX_BYTES + 1 }[size];
    const bytes = oversize.subarray(0, length);
    bytes.fill(0, 0, 16);
    if (content !== 'garbage' && length > 0) bytes.set(SIGNATURES[content].map((byte) => byte ?? 0));
    return bytes;
  }

  it('for every declared type, content and size class, admits exactly a supported matching image within the byte limit', () => {
    for (const declaredMediaType of DECLARED) {
      for (const content of CONTENTS) {
        for (const size of SIZES) {
          const bytes = input(content, size);
          const supported = (MEDIA_TYPES as readonly string[]).includes(declaredMediaType);
          const withinLimit = bytes.byteLength >= 1 && bytes.byteLength <= WORKSHOP_RAW_IMAGE_MAX_BYTES;
          const signature = MEDIA_TYPES.find((type) => carries(bytes, type));
          const label = `${declaredMediaType} ${content} ${size}`;
          // The declared type is the uploader's claim, so admission must refuse any string.
          const claim = { bytes, declaredMediaType: declaredMediaType as MediaType };
          const code = codeOf(() => requireWorkshopImageInput(claim));
          if (supported && withinLimit && signature === declaredMediaType) {
            expect(code, label).toBeUndefined();
            expect(requireWorkshopImageInput(claim)).toBe(declaredMediaType);
            continue;
          }
          // A rejection names a condition the input actually violates.
          const violated = {
            SOURCE_MEDIA_TYPE_UNSUPPORTED: !supported,
            SOURCE_SIZE_EXCEEDED: bytes.byteLength > WORKSHOP_RAW_IMAGE_MAX_BYTES,
            SOURCE_DECODE_FAILED: bytes.byteLength === 0 || signature === undefined,
            SOURCE_MEDIA_TYPE_MISMATCH: signature !== undefined && signature !== declaredMediaType,
          } as Record<string, boolean>;
          expect(code, label).toBeDefined();
          expect(violated[code!], `${label}: ${code}`).toBe(true);
          // Oversize input is refused before its signature is read.
          if (supported && size === 'over') expect(code, label).toBe('SOURCE_SIZE_EXCEEDED');
        }
      }
    }
  });
});

describe('source image dimensions', () => {
  const pixelBoundEdge = Math.floor(WORKSHOP_SOURCE_IMAGE_MAX_PIXELS / WORKSHOP_SOURCE_IMAGE_MAX_EDGE);
  const VALUES = [
    undefined, Number.NaN, Number.POSITIVE_INFINITY, -1, 0, 0.5, 1, 1.5,
    pixelBoundEdge, pixelBoundEdge + 1, WORKSHOP_SOURCE_IMAGE_MAX_EDGE - 1, WORKSHOP_SOURCE_IMAGE_MAX_EDGE,
    WORKSHOP_SOURCE_IMAGE_MAX_EDGE + 1, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 2,
  ];

  function admissible(width: number | undefined, height: number | undefined): boolean {
    return width !== undefined && height !== undefined
      && Number.isSafeInteger(width) && Number.isSafeInteger(height)
      && width >= 1 && height >= 1
      && width <= WORKSHOP_SOURCE_IMAGE_MAX_EDGE && height <= WORKSHOP_SOURCE_IMAGE_MAX_EDGE
      && width * height <= WORKSHOP_SOURCE_IMAGE_MAX_PIXELS;
  }

  it('for every pair of boundary values, admits exactly positive integer edges within both edge and pixel limits', () => {
    for (const width of VALUES) {
      for (const height of VALUES) {
        expect(codeOf(() => requireWorkshopImageDimensions(width, height)) === undefined, `${width} x ${height}`)
          .toBe(admissible(width, height));
      }
    }
  });

  it('admits every smaller image once it admits an image', () => {
    const edgeArb = fc.integer({ min: 1, max: WORKSHOP_SOURCE_IMAGE_MAX_EDGE + 16 });
    fc.assert(
      fc.property(edgeArb, edgeArb, fc.nat(), fc.nat(), (width, height, shrinkWidth, shrinkHeight) => {
        fc.pre(codeOf(() => requireWorkshopImageDimensions(width, height)) === undefined);
        const smaller = [1 + (shrinkWidth % width), 1 + (shrinkHeight % height)] as const;
        expect(codeOf(() => requireWorkshopImageDimensions(...smaller))).toBeUndefined();
      }),
      { numRuns: 300, seed: 20261209 },
    );
  });
});

describe('image normalization compute timeout', () => {
  it('for every boundary value, accepts exactly a positive safe integer within the deadline', () => {
    const deadline = WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS;
    for (const timeout of [-1, 0, 0.5, 1, deadline - 1, deadline, deadline + 1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const accepted = Number.isSafeInteger(timeout) && timeout >= 1 && timeout <= deadline;
      if (accepted) expect(requireWorkshopImageComputeTimeout(timeout)).toBe(timeout);
      else expect(() => requireWorkshopImageComputeTimeout(timeout)).toThrow(RangeError);
    }
  });
});
