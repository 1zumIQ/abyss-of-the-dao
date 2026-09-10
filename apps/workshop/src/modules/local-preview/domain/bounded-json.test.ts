import { describe, expect, it, vi } from 'vitest';

import {
  decodeBoundedLocalJsonBytes,
  readBoundedLocalJsonFile,
} from './bounded-json';
import { LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1 } from './limits';

const encoder = new TextEncoder();

function bytes(value: string): Uint8Array {
  return encoder.encode(value);
}

function bytesBuffer(value: string): ArrayBuffer {
  const encoded = bytes(value);
  const buffer = new ArrayBuffer(encoded.byteLength);
  new Uint8Array(buffer).set(encoded);
  return buffer;
}

function exactSizeJson(targetBytes: number): Uint8Array {
  const syntaxBytes = 13; // Four quoted strings, three commas, and two brackets.
  const payloadBytes = targetBytes - syntaxBytes;
  const baseLength = Math.floor(payloadBytes / 4);
  const remainder = payloadBytes % 4;
  const values = Array.from({ length: 4 }, (_, index) => (
    'a'.repeat(baseLength + (index < remainder ? 1 : 0))
  ));
  const result = bytes(JSON.stringify(values));
  if (result.byteLength !== targetBytes) throw new Error('Exact-size fixture is invalid');
  return result;
}

function expectCode(action: () => unknown, code: string): void {
  expect(action).toThrow(expect.objectContaining({ code }));
}

describe('bounded local JSON decoder', () => {
  it('counts containers, property names, and scalar values deterministically', () => {
    expect(decodeBoundedLocalJsonBytes(bytes('{"a":1}')).resourceUsage).toEqual({
      utf8Bytes: 7,
      jsonDepth: 1,
      jsonNodes: 3,
      maxStringUtf8Bytes: 1,
    });
    expect(decodeBoundedLocalJsonBytes(bytes('[null]')).resourceUsage).toMatchObject({
      jsonDepth: 1,
      jsonNodes: 2,
    });
    expect(decodeBoundedLocalJsonBytes(bytes('null')).resourceUsage).toMatchObject({
      jsonDepth: 0,
      jsonNodes: 1,
    });
  });

  it('accepts exactly 16 MiB and rejects one additional input byte', () => {
    const limit = LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1.utf8Bytes;
    const exact = decodeBoundedLocalJsonBytes(exactSizeJson(limit));
    expect(exact.resourceUsage.utf8Bytes).toBe(limit);

    expectCode(
      () => decodeBoundedLocalJsonBytes(new Uint8Array(limit + 1)),
      'LOCAL_SNAPSHOT_INPUT_BYTES_EXCEEDED',
    );
  });

  it('preflights File.size and independently checks the bytes returned by the file', async () => {
    const limit = LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1.utf8Bytes;
    const unread = vi.fn(async () => bytesBuffer('{}'));
    await expect(readBoundedLocalJsonFile({
      size: limit + 1,
      arrayBuffer: unread,
    })).rejects.toMatchObject({
      code: 'LOCAL_SNAPSHOT_DECLARED_BYTES_EXCEEDED',
      resourceViolation: {
        resource: 'utf8-bytes',
        limit,
        actual: limit + 1,
        stage: 'file-preflight',
      },
    });
    expect(unread).not.toHaveBeenCalled();

    await expect(readBoundedLocalJsonFile({
      size: 1,
      arrayBuffer: async () => new ArrayBuffer(limit + 1),
    })).rejects.toMatchObject({ code: 'LOCAL_SNAPSHOT_INPUT_BYTES_EXCEEDED' });
  });

  it('classifies invalid file metadata and read failures without input excerpts', async () => {
    await expect(readBoundedLocalJsonFile({
      size: Number.NaN,
      arrayBuffer: async () => bytesBuffer('{}'),
    })).rejects.toMatchObject({
      code: 'LOCAL_SNAPSHOT_FILE_INVALID',
      kind: 'input',
    });
    const secret = '/Users/private/secret-card.json';
    const cause = new Error(`Could not read ${secret}`);
    const failure = await readBoundedLocalJsonFile({
      size: 1,
      arrayBuffer: async () => {
        throw cause;
      },
    }).catch((error: unknown) => error);
    expect(failure).toMatchObject({
      code: 'LOCAL_SNAPSHOT_FILE_READ_FAILED',
      kind: 'io',
    });
    expect(failure).toHaveProperty('cause', cause);
    expect(JSON.stringify(failure)).not.toContain(secret);
  });

  it('uses fatal UTF-8 decoding while accepting an optional UTF-8 BOM', () => {
    expect(decodeBoundedLocalJsonBytes(Uint8Array.of(
      0xef, 0xbb, 0xbf, 0x7b, 0x7d,
    )).resourceUsage.utf8Bytes).toBe(5);

    for (const invalid of [
      Uint8Array.of(0xc3, 0x28),
      Uint8Array.of(0x80),
      Uint8Array.of(0xff, 0xfe, 0x7b, 0x00, 0x7d, 0x00),
    ]) {
      expectCode(
        () => decodeBoundedLocalJsonBytes(invalid),
        'LOCAL_SNAPSHOT_INVALID_UTF8',
      );
    }
  });

  it.each([
    '',
    ' ',
    '{/* no comments */}',
    '{"a":1,}',
    '{"a":1,"a":2}',
    '{}{}',
    '{} trailing',
    '1e999',
    '"\\ud800"',
  ])('rejects non-strict or ambiguous JSON: %j', (source) => {
    expectCode(
      () => decodeBoundedLocalJsonBytes(bytes(source)),
      'LOCAL_SNAPSHOT_INVALID_JSON',
    );
  });

  it('accepts 32 container levels and rejects level 33 before JSON.parse', () => {
    const nested = (depth: number) => `${'['.repeat(depth)}${']'.repeat(depth)}`;
    expect(decodeBoundedLocalJsonBytes(bytes(nested(32))).resourceUsage.jsonDepth).toBe(32);
    expectCode(
      () => decodeBoundedLocalJsonBytes(bytes(nested(33))),
      'LOCAL_SNAPSHOT_JSON_DEPTH_EXCEEDED',
    );
  });

  it('accepts exactly 200,000 nodes and rejects node 200,001', () => {
    const limit = LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1.jsonNodes;
    const jsonArray = (nodes: number) => `[${'null,'.repeat(nodes - 2)}null]`;
    expect(decodeBoundedLocalJsonBytes(bytes(jsonArray(limit))).resourceUsage.jsonNodes)
      .toBe(limit);
    expectCode(
      () => decodeBoundedLocalJsonBytes(bytes(jsonArray(limit + 1))),
      'LOCAL_SNAPSHOT_JSON_NODE_LIMIT_EXCEEDED',
    );
  });

  it('measures decoded strings and object keys in UTF-8 bytes', () => {
    const limit = LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1.stringUtf8Bytes;
    expect(decodeBoundedLocalJsonBytes(
      bytes(JSON.stringify('a'.repeat(limit))),
    ).resourceUsage.maxStringUtf8Bytes).toBe(limit);
    expect(decodeBoundedLocalJsonBytes(bytes(JSON.stringify('中😀')))
      .resourceUsage.maxStringUtf8Bytes).toBe(7);

    expectCode(
      () => decodeBoundedLocalJsonBytes(bytes(JSON.stringify('a'.repeat(limit + 1)))),
      'LOCAL_SNAPSHOT_JSON_STRING_LIMIT_EXCEEDED',
    );
    expectCode(
      () => decodeBoundedLocalJsonBytes(bytes(`{"${'k'.repeat(limit + 1)}":null}`)),
      'LOCAL_SNAPSHOT_JSON_STRING_LIMIT_EXCEEDED',
    );
  });
});
