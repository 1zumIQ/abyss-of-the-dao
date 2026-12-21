import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  MAX_REGISTRY_CURSOR_CHARS,
} from './contracts';
import {
  decodePackageListCursor,
  decodeRegistryTargetsCursor,
  encodePackageListCursor,
  encodeRegistryTargetsCursor,
  fingerprintPackageListQuery,
  fingerprintRegistryTargetsQuery,
} from '.';
import { packageListCursorCodec, RegistryCursorDigestFailed, registryTargetsCursorCodec } from './cursor';
import { runPromise } from '@daoyuan/effect-kit/run';

const position = {
  latestPublishedAt: '2026-07-19T02:00:00.123456Z',
  packageId: 'dlc:daoyuan.snow',
} as const;

const query = {
  query: 'café snow',
  type: 'dlc',
  tag: 'story',
} as const;

const encodeCanonicalValue = (value: unknown): string => Buffer
  .from(requireCanonicalJson(value), 'utf8')
  .toString('base64url');

afterEach(() => { vi.unstubAllGlobals(); });

describe('Workshop registry opaque cursor', () => {
  it('keeps query fingerprints and cursors stable without native SubtleCrypto', async () => {
    const fingerprint = await runPromise(fingerprintPackageListQuery(query));
    const cursor = await runPromise(encodePackageListCursor(position, query));
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
    await expect(runPromise(fingerprintPackageListQuery(query))).resolves.toBe(fingerprint);
    await expect(runPromise(encodePackageListCursor(position, query))).resolves.toBe(cursor);
  });

  it('keeps a failed digest the Registry\'s outage, not the client\'s invalid cursor', async () => {
    const cursor = await runPromise(encodePackageListCursor(position, query));
    const targetCursor = await runPromise(encodeRegistryTargetsCursor({ targetId: 'daoyuan.core' }, { query: 'core' }));
    const outage = new DOMException('The digest operation failed.', 'OperationError');
    vi.stubGlobal('crypto', {
      getRandomValues: crypto.getRandomValues.bind(crypto),
      subtle: { digest: () => Promise.reject(outage) },
    });

    const errors = await Promise.all([
      runPromise(decodePackageListCursor(cursor, { ...query, query: 'digest outage' })),
      runPromise(encodePackageListCursor(position, { ...query, query: 'another outage' })),
      runPromise(decodeRegistryTargetsCursor(targetCursor, { query: 'core' })),
    ].map((pending) => pending.catch((caught: unknown) => caught)));

    for (const error of errors) {
      expect(error).toBeInstanceOf(RegistryCursorDigestFailed);
      expect(error).toMatchObject({ cause: { code: 'CRYPTO_FAILED', cause: outage } });
      expect(error).not.toHaveProperty('code');
    }
  });

  it('keeps a defect while minting a cursor out of the client\'s cursor errors', async () => {
    const error = await runPromise(encodePackageListCursor({ ...position, latestPublishedAt: 'not a time' }, query))
      .catch((caught: unknown) => caught);

    expect(error).not.toHaveProperty('code');
  });

  it('roundtrips deterministic V1 JCS with canonical unpadded Base64URL', async () => {
    const first = await runPromise(encodePackageListCursor(position, query));
    const second = await runPromise(encodePackageListCursor(position, query));
    const json = Buffer.from(first, 'base64url').toString('utf8');

    expect(first).toBe(second);
    expect(first).not.toContain('=');
    expect(first.length).toBeLessThanOrEqual(MAX_REGISTRY_CURSOR_CHARS);
    expect(json).toBe(requireCanonicalJson(JSON.parse(json) as unknown));
    await expect(runPromise(decodePackageListCursor(first, query))).resolves.toEqual(position);
  });

  it('binds cursors to normalized query, type, and tag', async () => {
    const cursor = await runPromise(encodePackageListCursor(position, {
      query: '  cafe\u0301  snow  ',
      type: 'dlc',
      tag: 'story',
    }));

    await expect(runPromise(decodePackageListCursor(cursor, query))).resolves.toEqual(position);
    await expect(runPromise(decodePackageListCursor(cursor, {
      ...query,
      query: 'different',
    }))).rejects.toMatchObject({
      name: 'WorkshopRegistryError',
      code: 'CURSOR_QUERY_MISMATCH',
    });
    await expect(runPromise(decodePackageListCursor(cursor, {
      ...query,
      type: 'mod',
    }))).rejects.toMatchObject({
      name: 'WorkshopRegistryError',
      code: 'CURSOR_QUERY_MISMATCH',
    });
    await expect(runPromise(decodePackageListCursor(cursor, {
      ...query,
      tag: 'visual',
    }))).rejects.toMatchObject({
      name: 'WorkshopRegistryError',
      code: 'CURSOR_QUERY_MISMATCH',
    });
  });

  it('binds publisher package cursors to the public publisher scope', async () => {
    const leftPublisherId = `pub_v1_${'a'.repeat(32)}`;
    const rightPublisherId = `pub_v1_${'b'.repeat(32)}`;
    const cursor = await runPromise(encodePackageListCursor(position, {
      query: null,
      type: 'mod',
      publisherId: leftPublisherId,
    }));

    await expect(runPromise(decodePackageListCursor(cursor, {
      query: null,
      type: 'mod',
      publisherId: leftPublisherId,
    }))).resolves.toEqual(position);
    await expect(runPromise(decodePackageListCursor(cursor, {
      query: null,
      type: 'mod',
      publisherId: rightPublisherId,
    }))).rejects.toMatchObject({ code: 'CURSOR_QUERY_MISMATCH' });
    await expect(runPromise(decodePackageListCursor(cursor, {
      query: null,
      type: 'mod',
    }))).rejects.toMatchObject({ code: 'CURSOR_QUERY_MISMATCH' });
  });

  it('roundtrips target cursors and binds them to the normalized search', async () => {
    const targetPosition = { targetId: 'daoyuan.core' } as const;
    const cursor = await runPromise(encodeRegistryTargetsCursor(targetPosition, {
      query: '  cafe\u0301  snow ',
    }));

    await expect(runPromise(decodeRegistryTargetsCursor(cursor, {
      query: 'café snow',
    }))).resolves.toEqual(targetPosition);
    await expect(runPromise(decodeRegistryTargetsCursor(cursor, {
      query: 'different',
    }))).rejects.toMatchObject({ code: 'CURSOR_QUERY_MISMATCH' });
  });

  it('emits stable fingerprints for omitted, empty, and normalized query forms', async () => {
    await expect(runPromise(fingerprintPackageListQuery({}))).resolves.toBe(
      await runPromise(fingerprintPackageListQuery({ query: '', type: 'all' })),
    );
    await expect(runPromise(fingerprintPackageListQuery({
      query: ' cafe\u0301 ',
      type: 'all',
    }))).resolves.toBe(
      await runPromise(fingerprintPackageListQuery({ query: 'café', type: 'all' })),
    );
  });

  it.each([
    ['', 'empty'],
    ['AB', 'non-canonical trailing bits'],
    ['abc=', 'padding'],
    ['abc+', 'standard Base64 alphabet'],
    ['A'.repeat(MAX_REGISTRY_CURSOR_CHARS + 1), 'oversized'],
  ])('rejects %s cursor input (%s)', async (cursor) => {
    await expect(runPromise(decodePackageListCursor(cursor, query))).rejects.toMatchObject({
      name: 'WorkshopRegistryError',
      code: 'INVALID_CURSOR',
    });
  });

  it('rejects malformed UTF-8 and UTF-8 BOM prefixes', async () => {
    const valid = await runPromise(encodePackageListCursor(position, query));
    const bytes = Buffer.from(valid, 'base64url');
    const bomPrefixed = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), bytes])
      .toString('base64url');
    const malformedUtf8 = Buffer.from([0xc3, 0x28]).toString('base64url');

    await expect(runPromise(decodePackageListCursor(bomPrefixed, query))).rejects.toMatchObject({
      code: 'INVALID_CURSOR',
    });
    await expect(runPromise(decodePackageListCursor(malformedUtf8, query))).rejects.toMatchObject({
      code: 'INVALID_CURSOR',
    });
  });

  it('rejects non-JCS JSON before version decoding', async () => {
    const valid = await runPromise(encodePackageListCursor(position, query));
    const json = Buffer.from(valid, 'base64url').toString('utf8');
    const nonCanonical = Buffer.from(` ${json}`, 'utf8').toString('base64url');

    await expect(runPromise(decodePackageListCursor(nonCanonical, query))).rejects.toMatchObject({
      code: 'INVALID_CURSOR',
    });
  });

  it.each([null, true, [], ['cursor']])(
    'rejects a canonical non-object JSON root: %j',
    async (root) => {
      await expect(runPromise(decodePackageListCursor(
        encodeCanonicalValue(root),
        query,
      ))).rejects.toMatchObject({
        name: 'WorkshopRegistryError',
        code: 'INVALID_CURSOR',
      });
    },
  );

  it('normalizes canonical additive fields and rejects future schema versions', async () => {
    const queryFingerprint = await runPromise(fingerprintPackageListQuery(query));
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

    await expect(runPromise(decodePackageListCursor(unknownDataField, query))).resolves
      .toEqual(position);
    await expect(runPromise(decodePackageListCursor(unknownEnvelopeField, query))).resolves
      .toEqual(position);
    await expect(runPromise(decodePackageListCursor(futureVersion, query))).rejects.toMatchObject({
      name: 'WorkshopRegistryError',
      code: 'INVALID_CURSOR',
    });
  });

  it('strips current target-cursor additions and rejects future target cursors', async () => {
    const targetQuery = { query: 'core' } as const;
    const targetPosition = { targetId: 'daoyuan.core' } as const;
    const queryFingerprint = await runPromise(fingerprintRegistryTargetsQuery(targetQuery));
    const additive = encodeCanonicalValue({
      schemaVersion: 1,
      data: { ...targetPosition, queryFingerprint, databaseKey: 'private' },
      internal: true,
    });
    const future = encodeCanonicalValue({
      schemaVersion: 2,
      data: { ...targetPosition, queryFingerprint },
    });

    await expect(runPromise(decodeRegistryTargetsCursor(additive, targetQuery)))
      .resolves.toEqual(targetPosition);
    await expect(runPromise(decodeRegistryTargetsCursor(future, targetQuery)))
      .rejects.toMatchObject({ code: 'INVALID_CURSOR' });
  });

  it('reads the shipped V1 cursor envelope bytes frozen at the release reader', async () => {
    // Frozen bytes of the e693288 cursor writer: the canonical JSON envelope
    // that the opaque Base64URL cursor transports. Both lineages are
    // single-version.
    const decodedPackageList = decodeFrozenBytes(
      packageListCursorCodec,
      '{"schemaVersion":1,"data":{"latestPublishedAt":"2026-07-19T02:00:00.123456Z","packageId":"dlc:daoyuan.snow","queryFingerprint":"f45c68e67e0ea396016c747ee9239716ab880425fd1f7d9db991995f876c85fd"}}',
    );
    expect(decodedPackageList.data).toEqual({ ...position, queryFingerprint: 'f45c68e67e0ea396016c747ee9239716ab880425fd1f7d9db991995f876c85fd' });
    // The frozen fingerprint must keep binding the same normalized query.
    await expect(runPromise(fingerprintPackageListQuery({
      query: '  cafe\u0301  snow  ',
      type: 'dlc',
      tag: 'story',
    }))).resolves.toBe(decodedPackageList.data.queryFingerprint);

    const decodedTargets = decodeFrozenBytes(
      registryTargetsCursorCodec,
      '{"schemaVersion":1,"data":{"targetId":"daoyuan.core","queryFingerprint":"f46122b8abfc016814e8407cfd9b038af729d8fdaade6a983ed3554598d42fbc"}}',
    );
    expect(decodedTargets.data.targetId).toBe('daoyuan.core');
    await expect(runPromise(fingerprintRegistryTargetsQuery({ query: ' café snow ' })))
      .resolves.toBe(decodedTargets.data.queryFingerprint);
  });

  it('classifies a well-formed fingerprint mismatch separately', async () => {
    const cursor = encodeCanonicalValue({
      schemaVersion: 1,
      data: {
        ...position,
        queryFingerprint: 'f'.repeat(64),
      },
    });

    await expect(runPromise(decodePackageListCursor(cursor, query))).rejects.toMatchObject({
      name: 'WorkshopRegistryError',
      code: 'CURSOR_QUERY_MISMATCH',
    });
  });
});
