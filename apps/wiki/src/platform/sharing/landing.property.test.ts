import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { searchParamsRecordToURLSearchParams } from './landing';

vi.mock('./share-store', () => ({
  defaultShareStore: { get: async () => null },
}));

// Share queries carry messages with `+`, `&`, `=`, `%` and astral text that must survive the redirect.
const text = fc.array(fc.oneof(fc.constantFrom('+', '&', '=', '%', '%2B', ' ', '#', '?', '𠀀'), fc.string({ maxLength: 3 })), { maxLength: 5 })
  .map((parts) => parts.join(''));
const key = fc.constantFrom('name', 'version', 'message', 'fragment', 'rev', 'x y', '__proto__');

describe('share landing search parameters', () => {
  it('keeps every value of a page search-params record, repeats included, through its query string', () => {
    fc.assert(
      fc.property(
        fc.dictionary(key, fc.oneof(fc.constant(undefined), text, fc.array(text, { maxLength: 3 })), { maxKeys: 5 }),
        (record) => {
          const reparsed = new URLSearchParams(searchParamsRecordToURLSearchParams(record).toString());
          for (const [name, value] of Object.entries(record)) {
            expect(reparsed.getAll(name)).toEqual(value === undefined ? [] : Array.isArray(value) ? value : [value]);
          }
          expect(new Set(reparsed.keys())).toEqual(new Set(Object.entries(record)
            .filter(([, value]) => value !== undefined && (!Array.isArray(value) || value.length > 0))
            .map(([name]) => name)));
        },
      ),
      { numRuns: 200, seed: 20261235 },
    );
  });
});
