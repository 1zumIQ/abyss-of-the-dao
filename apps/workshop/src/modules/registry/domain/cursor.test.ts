import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { describe, expect, it } from '@jest/globals';

import {
  MAX_REGISTRY_CURSOR_CHARS,
  decodePackageListCursor,
  encodePackageListCursor,
  fingerprintPackageListQuery,
} from './index';

const position = {
  latestPublishedAt: '2026-07-19T02:00:00.123456Z',
  packageId: 'dlc:daoyuan.snow',
} as const;

const query = {
  query: 'café snow',
  type: 'dlc',
} as const;

const encodeCanonicalValue = (value: unknown): string => Buffer
  .from(requireCanonicalJson(value), 'utf8')
  .toString('base64url');

describe('Workshop registry opaque cursor', () => {
  it('roundtrips deterministic V1 JCS with canonical unpadded Base64URL', async () => {
    const first = await encodePackageListCursor(position, query);
    const second = await encodePackageListCursor(position, query);
    const json = Buffer.from(first, 'base64url').toString('utf8');

    expect(first).toBe(second);
    expect(first).not.toContain('=');
    expect(first.length).toBeLessThanOrEqual(MAX_REGISTRY_CURSOR_CHARS);
    expect(json).toBe(requireCanonicalJson(JSON.parse(json) as unknown));
    await expect(decodePackageListCursor(first, query)).resolves.toEqual(position);
  });

  it('binds cursors to normalized query and type but not spelling-equivalent input', async () => {
    const cursor = await encodePackageListCursor(position, {
      query: '  cafe\u0301  snow  ',
      type: 'dlc',
    });

    await expect(decodePackageListCursor(cursor, query)).resolves.toEqual(position);
    await expect(decodePackageListCursor(cursor, {
      ...query,
      query: 'different',
    })).rejects.toMatchObject({
      name: 'WorkshopRegistryError',
      code: 'CURSOR_QUERY_MISMATCH',
    });
    await expect(decodePackageListCursor(cursor, {
      ...query,
      type: 'mod',
    })).rejects.toMatchObject({
      name: 'WorkshopRegistryError',
      code: 'CURSOR_QUERY_MISMATCH',
    });
  });

  it('emits stable fingerprints for omitted, empty, and normalized query forms', async () => {
    await expect(fingerprintPackageListQuery({})).resolves.toBe(
      await fingerprintPackageListQuery({ query: '', type: 'all' }),
    );
    await expect(fingerprintPackageListQuery({
      query: ' cafe\u0301 ',
      type: 'all',
    })).resolves.toBe(
      await fingerprintPackageListQuery({ query: 'café', type: 'all' }),
    );
  });

  it.each([
    ['', 'empty'],
    ['AB', 'non-canonical trailing bits'],
    ['abc=', 'padding'],
    ['abc+', 'standard Base64 alphabet'],
    ['A'.repeat(MAX_REGISTRY_CURSOR_CHARS + 1), 'oversized'],
  ])('rejects %s cursor input (%s)', async (cursor) => {
    await expect(decodePackageListCursor(cursor, query)).rejects.toMatchObject({
      name: 'WorkshopRegistryError',
      code: 'INVALID_CURSOR',
    });
  });

  it('rejects malformed UTF-8 and UTF-8 BOM prefixes', async () => {
    const valid = await encodePackageListCursor(position, query);
    const bytes = Buffer.from(valid, 'base64url');
    const bomPrefixed = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), bytes])
      .toString('base64url');
    const malformedUtf8 = Buffer.from([0xc3, 0x28]).toString('base64url');

    await expect(decodePackageListCursor(bomPrefixed, query)).rejects.toMatchObject({
      code: 'INVALID_CURSOR',
    });
    await expect(decodePackageListCursor(malformedUtf8, query)).rejects.toMatchObject({
      code: 'INVALID_CURSOR',
    });
  });

  it('rejects non-JCS JSON before version decoding', async () => {
    const valid = await encodePackageListCursor(position, query);
    const json = Buffer.from(valid, 'base64url').toString('utf8');
    const nonCanonical = Buffer.from(` ${json}`, 'utf8').toString('base64url');

    await expect(decodePackageListCursor(nonCanonical, query)).rejects.toMatchObject({
      code: 'INVALID_CURSOR',
    });
  });

  it('rejects unknown fields and unknown future schema versions', async () => {
    const queryFingerprint = await fingerprintPackageListQuery(query);
    const data = { ...position, queryFingerprint };
    const unknownDataField = encodeCanonicalValue({
      schemaVersion: 1,
      data: { ...data, releaseId: '01890d57-02d8-7cc1-98a1-123456789abc' },
    });
    const unknownEnvelopeField = encodeCanonicalValue({
      schemaVersion: 1,
      data,
      internal: true,
    });
    const futureVersion = encodeCanonicalValue({
      schemaVersion: 2,
      data,
    });

    for (const cursor of [unknownDataField, unknownEnvelopeField, futureVersion]) {
      await expect(decodePackageListCursor(cursor, query)).rejects.toMatchObject({
        name: 'WorkshopRegistryError',
        code: 'INVALID_CURSOR',
      });
    }
  });

  it('classifies a well-formed fingerprint mismatch separately', async () => {
    const cursor = encodeCanonicalValue({
      schemaVersion: 1,
      data: {
        ...position,
        queryFingerprint: 'f'.repeat(64),
      },
    });

    await expect(decodePackageListCursor(cursor, query)).rejects.toMatchObject({
      name: 'WorkshopRegistryError',
      code: 'CURSOR_QUERY_MISMATCH',
    });
  });
});
