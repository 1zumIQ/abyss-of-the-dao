import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { runPromise } from '@daoyuan/effect-kit/run';

import { parseWorkshopJson, type WorkshopJsonParseOptions } from './http';

/** The parser as the routes run it, one Promise per request. */
function parseJson<Value>(request: Request, schema: z.ZodType<Value>, options?: WorkshopJsonParseOptions) {
  return runPromise(parseWorkshopJson(request, schema, options));
}

const anyJson = z.unknown();

/** Splits `bytes` at the given offsets; repeated offsets yield empty chunks. */
function chunksAt(bytes: Uint8Array, cuts: readonly number[]): Uint8Array[] {
  const offsets = [...cuts].map((cut) => cut % (bytes.byteLength + 1)).sort((a, b) => a - b);
  const chunks: Uint8Array[] = [];
  let start = 0;
  for (const offset of offsets) {
    chunks.push(bytes.slice(start, offset));
    start = offset;
  }
  chunks.push(bytes.slice(start));
  return chunks;
}

function streamedJsonRequest(
  chunks: readonly Uint8Array[],
  contentType = 'application/json; charset=utf-8',
): Request {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  return new Request('https://daoyuan.example/workshop/api/example', {
    method: 'POST',
    headers: { 'Content-Type': contentType },
    body,
    duplex: 'half',
  } as RequestInit);
}

const jsonTextArb = fc.jsonValue({ maxDepth: 3, stringUnit: 'grapheme' }).map((value) => JSON.stringify(value));
const cutsArb = fc.array(fc.nat(), { maxLength: 12 });

describe('Workshop bounded JSON request bodies', () => {
  it('decodes the same value whatever the chunk boundaries, and rejects exactly the bodies over the byte limit', async () => {
    await fc.assert(
      fc.asyncProperty(jsonTextArb, cutsArb, fc.integer({ min: -3, max: 3 }), async (text, cuts, slack) => {
        const bytes = new TextEncoder().encode(text);
        const maxBytes = Math.max(1, bytes.byteLength + slack);

        const result = await parseJson(streamedJsonRequest(chunksAt(bytes, cuts)), anyJson, { maxBytes });

        if (bytes.byteLength > maxBytes) {
          expect(result).toEqual({ ok: false, code: 'PAYLOAD_TOO_LARGE', status: 413 });
        } else {
          expect(result).toEqual({ ok: true, value: JSON.parse(text) });
        }
      }),
      { numRuns: 200, seed: 20261208 },
    );
  });

  it('keeps long multi-byte text intact across its internal text segments', async () => {
    const alphabet = fc.constantFrom('a', 'é', '文', '\u{1f600}', '\u{20bb7}');
    await fc.assert(
      fc.asyncProperty(
        fc.array(alphabet, { minLength: 1, maxLength: 8 }),
        fc.integer({ min: 20_000, max: 45_000 }),
        cutsArb,
        async (pattern, repeats, cuts) => {
          const value = pattern.join('').repeat(Math.ceil(repeats / pattern.length));
          const text = JSON.stringify({ value });
          const bytes = new TextEncoder().encode(text);

          const result = await parseJson(streamedJsonRequest(chunksAt(bytes, cuts)), anyJson, {
            maxBytes: bytes.byteLength,
          });

          expect(result).toEqual({ ok: true, value: { value } });
        },
      ),
      { numRuns: 20, seed: 20261209 },
    );
  });

  it('rejects any malformed UTF-8 sequence as an invalid request wherever the chunks split it', async () => {
    const malformed = fc.constantFrom(
      [0xff],
      [0x80],
      [0xc0, 0xaf],
      [0xe4, 0xb8],
      [0xed, 0xa0, 0x80],
      [0xf0, 0x9f, 0x98],
      [0xf4, 0x90, 0x80, 0x80],
    );
    await fc.assert(
      fc.asyncProperty(jsonTextArb, malformed, fc.nat(), cutsArb, async (text, sequence, at, cuts) => {
        const valid = new TextEncoder().encode(text);
        const position = at % (valid.byteLength + 1);
        const bytes = new Uint8Array([
          ...valid.subarray(0, position),
          ...sequence,
          ...valid.subarray(position),
        ]);

        const result = await parseJson(streamedJsonRequest(chunksAt(bytes, cuts)), anyJson, {
          maxBytes: bytes.byteLength,
        });

        expect(result).toEqual({ ok: false, code: 'INVALID_REQUEST', status: 400 });
      }),
      { numRuns: 200, seed: 20261210 },
    );
  });

  it('accepts application/json with only a UTF-8 charset, in any case and spacing, and refuses every other media type or parameter', async () => {
    const spaces = fc.constantFrom('', ' ', '  ', '\t');
    const casing = (value: string) => fc.array(fc.boolean(), { minLength: value.length, maxLength: value.length })
      .map((upper) => [...value].map((character, index) => (upper[index] ? character.toUpperCase() : character)).join(''));
    const charsetParameter = fc.tuple(spaces, casing('charset'), spaces, casing('utf-8'), fc.boolean(), spaces)
      .map(([before, name, around, value, quoted, after]) => `${before}${name}=${around}${quoted ? `"${value}"` : value}${after}`);
    const acceptedType = fc.tuple(spaces, casing('application/json'), spaces, fc.array(charsetParameter, { maxLength: 2 }))
      .map(([before, type, after, parameters]) => [`${before}${type}${after}`, ...parameters].join(';'));
    const refusedParameter = fc.constantFrom('charset=latin1', 'charset=utf8', 'boundary=x', 'q=1', 'charset', '=utf-8', '');
    const refusedType = fc.oneof(
      fc.tuple(acceptedType, refusedParameter).map(([type, parameter]) => `${type};${parameter}`),
      fc.constantFrom('text/json', 'application/jsonx', 'application/json+x', 'application/x-json', 'json', '', 'application/ld+json'),
    );
    const body = [new TextEncoder().encode('{"value":1}')];

    await fc.assert(
      fc.asyncProperty(acceptedType, refusedType, async (accepted, refused) => {
        await expect(parseJson(streamedJsonRequest(body, accepted), anyJson))
          .resolves.toEqual({ ok: true, value: { value: 1 } });
        await expect(parseJson(streamedJsonRequest(body, refused), anyJson))
          .resolves.toEqual({ ok: false, code: 'UNSUPPORTED_MEDIA_TYPE', status: 415 });
      }),
      { numRuns: 150, seed: 20261211 },
    );
  });
});
