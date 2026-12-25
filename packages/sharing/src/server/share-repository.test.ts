import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import {
  SHARE_FRAGMENT_MAX_LENGTH,
  SHARE_MESSAGE_MAX_LENGTH,
} from '@daoyuan/sharing/domain';
import {
  createRedisShareStore,
  createShareId,
  type SharePayload,
  sharePayloadCodec,
  SHARE_SCHEMA_VERSION,
} from './share-repository';
import type { RedisStringStore } from '@daoyuan/redis/server';

const envelope = (data: unknown, schemaVersion: number = 2) => ({ schemaVersion, data });
/** What a stored value reads as; null for one no reader accepts. */
const read = (stored: unknown) => {
  const share = sharePayloadCodec.safeDecode(stored);
  return share.success ? share.data.data : null;
};

describe('Redis share repository', () => {
  it('uses the stable share keyspace and atomic 30-day expiry capability', async () => {
    let stored: unknown;
    const setIfAbsentWithExpiry = vi.fn<RedisStringStore['setIfAbsentWithExpiry']>(async (_key, value) => {
      stored = value;
      return true;
    });
    const get = vi.fn(async () => stored ?? null);
    const unreadable = vi.fn();
    const store = createRedisShareStore({
      get: get as unknown as RedisStringStore['get'],
      setIfAbsentWithExpiry,
    }, unreadable);
    const { kind, ...data } = {
      kind: 'character' as const,
      name: '林若悠',
      version: 'v51' as const,
      rev: 1 as const,
      createdAt: '2026-06-08T00:00:00.000Z',
    };
    const payload = { kind, ...data };

    await expect(store.create('abc123xyz', payload, 2_592_000)).resolves.toBe(true);
    await expect(store.get('abc123xyz')).resolves.toEqual(payload);

    expect(setIfAbsentWithExpiry).toHaveBeenCalledWith(
      'share:abc123xyz',
      // A character share stays readable to a build from before v3.
      { schemaVersion: 2, data },
      { seconds: 2_592_000 },
    );
    expect(get).toHaveBeenCalledWith('share:abc123xyz');

    expect(unreadable).not.toHaveBeenCalled();
    stored = undefined;
    await expect(store.get('expired12')).resolves.toBeNull();
    expect(unreadable).not.toHaveBeenCalled();
    stored = { schemaVersion: SHARE_SCHEMA_VERSION, data: {} };
    await expect(store.get('corrupt12')).resolves.toBeNull();
    expect(unreadable).toHaveBeenCalledExactlyOnceWith(expect.any(Error), 0);
  });
});

describe('stored share payload parsing', () => {
  it('rejects incomplete and invalid character shares', () => {
    const basePayload = {
      name: '林若悠',
      version: 'v51',
      createdAt: '2026-06-08T00:00:00.000Z',
    };

    expect(read(envelope(basePayload))).not.toBeNull();
    expect(read(envelope({ ...basePayload, createdAt: undefined }))).toBeNull();
    expect(read(envelope({ ...basePayload, name: '   ' }))).toBeNull();
    expect(read(envelope({ ...basePayload, version: 'latest' }))).toBeNull();
    // No v2 writer ever left the version out.
    expect(read(envelope({ ...basePayload, version: undefined }))).toBeNull();
  });

  it('returns a canonical bounded payload', () => {
    expect(read(envelope({
      name: '  林若悠  ',
      version: 'V51',
      rev: '2',
      portrait: 'FEMALE',
      message: `  ${'问'.repeat(SHARE_MESSAGE_MAX_LENGTH + 20)}  `,
      fragment: `  ${'设'.repeat(SHARE_FRAGMENT_MAX_LENGTH + 20)}  `,
      createdAt: '2026-06-08T00:00:00.000Z',
    }))).toEqual({
      kind: 'character',
      name: '林若悠',
      version: 'v51',
      rev: 2,
      portrait: 'female',
      message: '问'.repeat(SHARE_MESSAGE_MAX_LENGTH),
      fragment: '设'.repeat(SHARE_FRAGMENT_MAX_LENGTH),
      createdAt: '2026-06-08T00:00:00.000Z',
    });
  });

  it('ignores unsupported portrait hints without rejecting the stored share', () => {
    expect(read(envelope({
      name: '韩立',
      version: 'v52',
      portrait: 'dragon',
      createdAt: '2026-06-08T00:00:00.000Z',
    }))).toEqual({
      kind: 'character',
      name: '韩立',
      version: 'v52',
      rev: 1,
      createdAt: '2026-06-08T00:00:00.000Z',
    });
  });

  it('decodes the shipped v2 payload bytes and rejects the expired flat v1 bytes', () => {
    // Frozen bytes of the pre-envelope Redis writer, last written before
    // Production c41e68ed5 (2026-07-17) and expired by the 30-day share TTL,
    // and of the v2 envelope writer.
    const frozenSharePayloadV1Json =
      '{"schemaVersion":1,"name":"林若悠","version":"v51","rev":1,"portrait":"female","message":"来看看这位角色","createdAt":"2026-06-08T00:00:00.000Z"}';
    const frozenSharePayloadV2Json =
      '{"schemaVersion":2,"data":{"name":"韩立","version":"v52","createdAt":"2026-06-08T00:00:00.000Z","fragment":"第一行\\n第二行"}}';

    expect(sharePayloadCodec.safeDecodeJson(frozenSharePayloadV1Json).success).toBe(false);
    expect(decodeFrozenBytes(sharePayloadCodec, frozenSharePayloadV2Json)).toEqual({
      schemaVersion: SHARE_SCHEMA_VERSION,
      data: {
        kind: 'character',
        name: '韩立',
        version: 'v52',
        rev: 2,
        fragment: '第一行\n第二行',
        createdAt: '2026-06-08T00:00:00.000Z',
      },
    });
  });

  it.each([
    ['records written before the sharer locale', undefined, undefined],
    ['a Chinese sharer', 'zh', 'zh'],
    ['an English sharer', 'en', 'en'],
    ['an unsupported language', 'fr', undefined],
  ])('reads the sharer locale of %s', (_case, storedLocale, locale) => {
    // Literal v2 bytes; the locale field was added within v2.
    const json = storedLocale === undefined
      ? '{"schemaVersion":2,"data":{"name":"韩立","version":"v52","createdAt":"2026-06-08T00:00:00.000Z"}}'
      : `{"schemaVersion":2,"data":{"name":"韩立","version":"v52","locale":"${storedLocale}","createdAt":"2026-06-08T00:00:00.000Z"}}`;

    expect(read(JSON.parse(json))).toEqual({
      kind: 'character',
      name: '韩立',
      version: 'v52',
      rev: 1,
      ...(locale ? { locale } : {}),
      createdAt: '2026-06-08T00:00:00.000Z',
    });
  });

  const recorded = { message: '推荐', locale: 'zh', createdAt: '2026-06-08T00:00:00.000Z' } as const;
  it.each<[string, SharePayload]>([
    ['a package', { kind: 'package', packageId: 'dlc:daoyuan.snow', ...recorded }],
    ['an exact release', { kind: 'release', packageId: 'dlc:daoyuan.snow', version: '1.2.0', ...recorded }],
    ['a passage of a Workshop entry', {
      kind: 'wiki-entry',
      entryKind: 'lore',
      entryId: 'workshop:0198f2a0-0000-7000-8000-000000000001',
      fragment: '第一行\n第二行',
      ...recorded,
    }],
  ])('writes %s as v3, which it reads back unchanged', (_case, payload) => {
    const stored = sharePayloadCodec.encode(payload);

    expect(stored).toEqual({ schemaVersion: 3, data: payload });
    expect(read({ ...stored, futureRoot: true, data: { ...stored.data, futureData: true } })).toEqual(payload);
    expect(read({ ...stored, schemaVersion: SHARE_SCHEMA_VERSION + 1 })).toBeNull();
  });
});

describe('share id generation', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns a URL-safe id without requiring Redis environment variables', () => {
    vi.stubEnv('KV_REST_API_URL', '');
    vi.stubEnv('KV_REST_API_TOKEN', '');

    const id = createShareId();

    expect(id).toMatch(/^[A-Za-z0-9_-]{12}$/);
  });
});
