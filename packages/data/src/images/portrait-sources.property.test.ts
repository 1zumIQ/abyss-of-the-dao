import fc from 'fast-check';
import { REGISTERED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { describe, expect, it } from 'vitest';

import {
  PORTRAIT_TYPES,
  appendSourceImageHistory,
  applySourceImageOverrides,
  flattenSourceImages,
  type SourceImageMap,
  type SourcePortraitHistory,
  type SourcePortraitOverrides,
} from './portrait-sources';

const OBJECT_PROTOTYPE_NAMES = [...new Set(['__proto__', ...Object.getOwnPropertyNames(Object.prototype)])];
const version = REGISTERED_VERSION_KEYS[0]!;

function record<T>(entries: readonly (readonly [string, T])[]): Record<string, T> {
  const result: Record<string, T> = {};
  for (const [key, value] of entries) {
    Object.defineProperty(result, key, { value, enumerable: true, writable: true, configurable: true });
  }
  return result;
}

function own<T>(map: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.getOwnPropertyDescriptor(map, key)?.value as T | undefined;
}

const nameArb = fc.constantFrom('甲', '乙', '__proto__', 'constructor', 'toString');
const urlArb = fc.constantFrom(...['a', 'b', 'c', 'd', 'e'].map((name) => `https://example.com/${name}.png`));
const themeArb = fc.constantFrom(...PORTRAIT_TYPES);
/** Current source images: each name holds unique URLs, as decoding and overrides produce. */
const imagesArb: fc.Arbitrary<SourceImageMap> = fc.uniqueArray(nameArb, { maxLength: 4 }).chain((names) => fc.tuple(
  ...names.map((name) => fc.uniqueArray(fc.record({ url: urlArb, theme: themeArb }), {
    selector: ({ url }) => url,
    minLength: 1,
    maxLength: 4,
  }).map((images) => [name, images.map((image) => ({ ...image, tags: [] as string[] }))] as const)),
)).map((entries) => record(entries));
const historyArb: fc.Arbitrary<SourcePortraitHistory> = fc.record(
  Object.fromEntries(PORTRAIT_TYPES.map((type) => [
    type,
    fc.array(fc.tuple(nameArb, fc.array(urlArb, { maxLength: 3 })), { maxLength: 3 }).map((entries) => record(entries)),
  ])),
  { requiredKeys: [] },
);

describe('source image history', () => {
  it.each(OBJECT_PROTOTYPE_NAMES)('for every Object.prototype name, keeps %s through overrides, history and flattening', (name) => {
    const overrides: SourcePortraitOverrides = { default: record([[name, ['https://example.com/default.png']]]) };
    const history: SourcePortraitHistory = { special: record([[name, ['https://example.com/special.png']]]) };

    const images = appendSourceImageHistory(applySourceImageOverrides({}, overrides), history);

    expect(Object.keys(images)).toEqual([name]);
    expect(flattenSourceImages(version, images).map(({ name: owner, theme, index }) => [owner, theme, index]))
      .toEqual([[name, 'default', 0], [name, 'special', 1]]);
    expect(Object.getPrototypeOf(images)).toBe(Object.prototype);
  });

  it('only fills URLs a character lacks, after its current images, once each', () => {
    fc.assert(
      fc.property(imagesArb, historyArb, (images, history) => {
        const result = appendSourceImageHistory(images, history);
        const historyNames = new Set(PORTRAIT_TYPES.flatMap((type) => Object.keys(history[type] ?? {})));
        expect(new Set(Object.keys(result))).toEqual(new Set([...Object.keys(images), ...historyNames]));
        for (const name of Object.keys(result)) {
          const before = own(images, name) ?? [];
          const after = own(result, name)!;
          expect(after.slice(0, before.length)).toEqual(before);
          const urls = after.map(({ url }) => url);
          expect(new Set(urls).size).toBe(urls.length);
          for (const type of PORTRAIT_TYPES) {
            for (const url of own(history[type] ?? {}, name) ?? []) expect(urls).toContain(url);
          }
        }
      }),
      { numRuns: 200, seed: 20261208 },
    );
  });

  it('changes nothing when the same history is appended twice', () => {
    fc.assert(
      fc.property(imagesArb, historyArb, (images, history) => {
        const once = appendSourceImageHistory(images, history);
        expect(appendSourceImageHistory(once, history)).toEqual(once);
      }),
      { numRuns: 200, seed: 20261209 },
    );
  });

  it('replaces only the overridden theme of one character and leaves every other image as it was', () => {
    fc.assert(
      fc.property(imagesArb, nameArb, themeArb, fc.option(fc.uniqueArray(urlArb, { minLength: 1, maxLength: 3 })), (
        images, name, theme, urls,
      ) => {
        const result = applySourceImageOverrides(images, { [theme]: record([[name, urls]]) });
        const current = own(images, name) ?? [];
        const replaced = own(result, name) ?? [];
        expect(replaced.filter((image) => image.theme === theme).map(({ url }) => url)).toEqual(urls ?? []);
        expect(replaced.filter((image) => image.theme !== theme)).toEqual(current.filter((image) => image.theme !== theme));
        expect(Object.hasOwn(result, name)).toBe(replaced.length > 0);
        for (const other of Object.keys(images).filter((key) => key !== name)) {
          expect(own(result, other)).toEqual(own(images, other));
        }
      }),
      { numRuns: 200, seed: 20261210 },
    );
  });
});
