// @vitest-environment node

import { createHash } from 'node:crypto';
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';

import {
  bytesToHex,
  differingRegexFields,
  domainHash,
  entryKey,
  nextFreeUid,
  observedRegexEvidence,
} from './support';
import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import { runPromise } from '@daoyuan/effect-kit/run';

describe('Tavern controller support', () => {
  it('allocates the smallest UID not in use, records it, and never repeats one', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.nat({ max: 40 }), { maxLength: 30 }),
        fc.integer({ min: 1, max: 12 }),
        (initial, draws) => {
          const used = new Set(initial);
          const allocated: number[] = [];
          for (let draw = 0; draw < draws; draw += 1) {
            const before = new Set(used);
            const uid = nextFreeUid(used);
            expect(before.has(uid)).toBe(false);
            for (let smaller = 0; smaller < uid; smaller += 1) expect(before.has(smaller)).toBe(true);
            expect(used.has(uid)).toBe(true);
            allocated.push(uid);
          }
          expect(new Set(allocated).size).toBe(allocated.length);
        },
      ),
      { numRuns: 200, seed: 20261220 },
    );
  });

  it('encodes bytes as lowercase hexadecimal like node:crypto', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 64 }), (bytes) => {
        expect(bytesToHex(bytes)).toBe(Buffer.from(bytes).toString('hex'));
      }),
      { numRuns: 200, seed: 20261221 },
    );
  });

  it('hashes the canonical domain and value with SHA-256, separating domains', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.stringMatching(/^[a-z][a-z.-]{0,23}$/u),
        fc.stringMatching(/^[a-z][a-z.-]{0,23}$/u),
        fc.string({ unit: 'grapheme-ascii', maxLength: 24 }),
        async (domain, otherDomain, value) => {
          // {"domain","value"} keys are already in canonical order; ASCII strings escape identically.
          const expected = createHash('sha256').update(JSON.stringify({ domain, value })).digest('hex');
          await expect(runPromise(domainHash(domain, value))).resolves.toBe(expected);
          if (otherDomain !== domain) {
            expect(await runPromise(domainHash(otherDomain, value))).not.toBe(expected);
          }
        },
      ),
      { numRuns: 100, seed: 20261222 },
    );
  });

  it('frees the hashed encoding once its digest settles', async () => {
    const digest = vi.spyOn(nativeSubtleForTest(), 'digest');
    try {
      const value = 'x'.repeat(4096);
      const expected = createHash('sha256').update(JSON.stringify({ domain: 'test', value })).digest('hex');
      await expect(runPromise(domainHash('test', value))).resolves.toBe(expected);
      const [, input] = digest.mock.lastCall!;
      expect((input as Uint8Array).byteLength).toBe(0);
    } finally {
      digest.mockRestore();
    }
  });

  it('keeps package and entry IDs apart in an entry key', () => {
    const idArb = fc.string({ maxLength: 8 }).filter((value) => !value.includes('\u0000'));
    fc.assert(
      fc.property(idArb, idArb, idArb, idArb, (leftPackage, leftEntry, rightPackage, rightEntry) => {
        const same = leftPackage === rightPackage && leftEntry === rightEntry;
        expect(entryKey(leftPackage, leftEntry) === entryKey(rightPackage, rightEntry)).toBe(same);
      }),
      { numRuns: 300, seed: 20261223 },
    );
  });

  it('names a field as differing exactly when its canonical values differ, in sorted order', () => {
    const fieldValueArb = fc.option(fc.oneof(fc.boolean(), fc.constantFrom('a', 'b'), fc.constant(null)), { nil: undefined });
    const recordArb = fc.record({
      findRegex: fieldValueArb,
      replaceString: fieldValueArb,
      disabled: fieldValueArb,
      markdownOnly: fieldValueArb,
    }, { requiredKeys: [] });
    fc.assert(
      fc.property(recordArb, recordArb, (observed, expected) => {
        const fields = differingRegexFields(observed, expected);
        const keys = [...new Set([...Object.keys(observed), ...Object.keys(expected)])];
        const absentAsNull = (value: unknown) => value ?? null;
        const differing = keys.filter((key) => (
          absentAsNull(observed[key as keyof typeof observed]) !== absentAsNull(expected[key as keyof typeof expected])
        ));
        expect([...fields]).toEqual([...differing].sort());
        expect(differingRegexFields(expected, observed)).toEqual(fields);
      }),
      { numRuns: 200, seed: 20261224 },
    );
  });

  it('lists every observed Regex the evidence names, bounded, with positions and an exact omitted count', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ id: fc.constantFrom('a', 'b', 'c', 'd'), enabled: fc.boolean() }), { maxLength: 40, size: 'max' }),
        fc.array(fc.option(fc.constantFrom('a', 'b', 'x'), { nil: null }), { maxLength: 4 }),
        (regexes, ids) => {
          const evidence = observedRegexEvidence(regexes as never, ids);
          const named: readonly (string | null)[] = ids;
          const wanted = regexes.flatMap((regex, index) => (named.includes(regex.id) ? [index + 1] : []));
          const positions = evidence.observed.map(({ position }) => position);
          expect(positions).toEqual(wanted.slice(0, positions.length));
          expect(positions.length + evidence.omittedObservedCount).toBe(wanted.length);
          for (const { position, id, enabled } of evidence.observed) {
            expect(regexes[position - 1]).toEqual({ id, enabled });
          }
        },
      ),
      { numRuns: 200, seed: 20261225 },
    );
  });
});
