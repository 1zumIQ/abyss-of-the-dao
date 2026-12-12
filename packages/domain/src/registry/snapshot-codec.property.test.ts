import { createHash } from 'node:crypto';

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { isWellFormedUnicode } from '@daoyuan/schema/text';

import { verifyRegistryVersionedCanonicalWireBytes } from './snapshot-codec';

const utf8 = new TextEncoder();

// Integer-like keys enumerate before other keys in JSON.parse results, and
// astral keys sort before U+E000 by UTF-16 units: both decide whether the
// verifier may trust the parsed member order.
const keyArb = fc.oneof(
  fc.constantFrom('0', '1', '9', '10', '01', '-1', 'a', 'B', '', '\u{10000}', '道', '__proto__', ''),
  fc.string({ maxLength: 4 }),
).filter(isWellFormedUnicode);

const jsonValueArb: fc.Arbitrary<unknown> = fc.letrec((tie) => ({
  value: fc.oneof(
    { depthSize: 'small' },
    fc.constant(null),
    fc.boolean(),
    fc.integer({ min: -1_000, max: 1_000 }),
    fc.double({ noNaN: true, noDefaultInfinity: true }).map((n) => (Object.is(n, -0) ? 0 : n)),
    fc.oneof(fc.string({ maxLength: 8 }), fc.constantFrom('\u{1F600}', '"\\/\b', ' ', 'é')).filter(isWellFormedUnicode),
    fc.array(tie('value'), { maxLength: 4 }),
    fc.array(fc.tuple(keyArb, tie('value')), { maxLength: 5 }).map((members) => {
      const record: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
      for (const [key, value] of members) record[key] = value;
      return record;
    }),
  ),
})).value;

/** Texts that encode the same value differently, or nearly the same value. */
function variantsOf(value: unknown, canonical: string): readonly string[] {
  const variants = [
    canonical,
    `﻿${canonical}`,
    ` ${canonical}`,
    `${canonical}\n`,
    JSON.stringify(value, null, 1),
    // Native order: integer-like keys first, then insertion order.
    JSON.stringify(value),
    canonical.replace(/[^\u0000-\u007f]/u, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`),
    canonical.replace(/\//u, '\\/'),
    canonical.replace(/(?<=[:[,])(-?\d+)(?=[,\]}])/u, '$1.0'),
    canonical.replace(/(?<=[:[,])(\d+)(?=[,\]}])/u, '-$1'),
  ];
  const firstMember = /^\{("(?:[^"\\]|\\.)*":(?:null|true|false|-?\d[^,}]*|"(?:[^"\\]|\\.)*"))/u.exec(canonical);
  if (firstMember) variants.push(`{${firstMember[1]},${canonical.slice(1)}`);
  return variants;
}

function canonicalOracle(bytes: Uint8Array): boolean {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    return Buffer.from(canonicalizeJson(JSON.parse(text) as unknown), 'utf8').equals(Buffer.from(bytes));
  } catch {
    return false;
  }
}

async function verify(bytes: Uint8Array) {
  return verifyRegistryVersionedCanonicalWireBytes({
    lineage: 'registry-index',
    bytes,
    maxCanonicalByteLength: 1 << 20,
    decode: (input) => ({ sourceSchemaVersion: 1, current: input }),
  });
}

async function accepts(bytes: Uint8Array): Promise<boolean> {
  try {
    await verify(bytes);
    return true;
  } catch (error) {
    expect(error).toMatchObject({ code: 'REGISTRY_CANONICAL_WIRE_BYTES_INVALID' });
    return false;
  }
}

describe('Registry canonical wire byte verification', () => {
  it('accepts canonical bytes with their SHA-256 identity and the parsed value', async () => {
    await fc.assert(
      fc.asyncProperty(jsonValueArb, async (value) => {
        const canonical = canonicalizeJson(value);
        const bytes = utf8.encode(canonical);
        const verified = await verify(bytes);

        expect(verified.current).toEqual(JSON.parse(canonical));
        expect(verified.identity.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
        expect(verified.identity.byteLength).toBe(bytes.byteLength);
        expect(verified.identity.canonicalJson).toBe(canonical);
      }),
      { numRuns: 150, seed: 20261214 },
    );
  });

  it('accepts a text exactly when its bytes are the RFC 8785 form of the value it parses to', async () => {
    await fc.assert(
      fc.asyncProperty(jsonValueArb, async (value) => {
        const canonical = canonicalizeJson(value);
        for (const variant of variantsOf(value, canonical)) {
          const bytes = utf8.encode(variant);
          expect(await accepts(bytes)).toBe(canonicalOracle(bytes));
        }
      }),
      { numRuns: 150, seed: 20261215 },
    );
  });

  it('accepts a byte-level edit of canonical bytes exactly when the result is still canonical', async () => {
    const editArb = fc.record({
      at: fc.nat(),
      kind: fc.constantFrom('replace', 'insert', 'delete'),
      byte: fc.constantFrom(0x20, 0x22, 0x2c, 0x30, 0x5c, 0x7b, 0x7d, 0x80, 0xbf, 0xc3, 0xef, 0xff),
    });
    await fc.assert(
      fc.asyncProperty(jsonValueArb, editArb, async (value, edit) => {
        const bytes = [...utf8.encode(canonicalizeJson(value))];
        const at = edit.at % (bytes.length + 1);
        if (edit.kind === 'insert') bytes.splice(at, 0, edit.byte);
        else if (at < bytes.length && edit.kind === 'replace') bytes[at] = edit.byte;
        else if (at < bytes.length) bytes.splice(at, 1);
        const edited = Uint8Array.from(bytes);
        expect(await accepts(edited)).toBe(canonicalOracle(edited));
      }),
      { numRuns: 200, seed: 20261216 },
    );
  });
});
