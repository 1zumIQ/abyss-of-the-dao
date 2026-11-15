import { describe, expect, it } from 'vitest';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/content/character/registry';
import { APPLAUSE_MAX_BATCH_CHARACTERS, APPLAUSE_MAX_BATCH_DELTA } from '@daoyuan/applause/domain';
import { APPLAUSE_SCHEMA_VERSION } from '@daoyuan/applause/protocol';
import { parseApplausePostRequest, parseApplauseQuotaRequest } from './request';

const characterId = ACTIVE_APPLAUSE_CHARACTERS[0].characterId;

function post(body: BodyInit | null, headers: HeadersInit = { 'Content-Type': 'application/json' }) {
  return new Request('https://example.test/api/v1/characters/applause', {
    method: 'POST',
    headers,
    body,
    ...(body instanceof ReadableStream ? { duplex: 'half' } : {}),
  } as RequestInit);
}

describe('parseApplausePostRequest', () => {
  it('accepts the current envelope and preserves request order', async () => {
    const secondId = ACTIVE_APPLAUSE_CHARACTERS[1].characterId;
    const parsed = await parseApplausePostRequest(post(JSON.stringify({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: {
        increments: [
          { characterId: secondId, delta: 2 },
          { characterId, delta: 3 },
        ],
      },
    }), { 'Content-Type': 'Application/JSON; Charset="UTF-8"' }));
    expect(parsed).toEqual({
      ok: true,
      value: {
        schemaVersion: APPLAUSE_SCHEMA_VERSION,
        increments: [
          { characterId: secondId, delta: 2 },
          { characterId, delta: 3 },
        ],
      },
      totalDelta: 5,
    });
  });

  it('rejects the retired flat v1 body and strips additive unknown fields', async () => {
    await expect(parseApplausePostRequest(post(JSON.stringify({
      schemaVersion: 1,
      increments: [{ characterId, delta: 1 }],
    })))).resolves.toMatchObject({ ok: false, status: 400 });
    await expect(parseApplausePostRequest(post(JSON.stringify({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: { increments: [{ characterId, delta: 1, futureIncrementField: true }] },
      futureRootField: true,
    })))).resolves.toEqual({
      ok: true,
      value: {
        schemaVersion: APPLAUSE_SCHEMA_VERSION,
        increments: [{ characterId, delta: 1 }],
      },
      totalDelta: 1,
    });
  });

  it('accepts exactly 100 total delta and rejects 101 without changing schema version', async () => {
    const secondId = ACTIVE_APPLAUSE_CHARACTERS[1].characterId;
    await expect(parseApplausePostRequest(post(JSON.stringify({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: {
        increments: [
          { characterId, delta: 60 },
          { characterId: secondId, delta: 40 },
        ],
      },
    })))).resolves.toMatchObject({ ok: true, totalDelta: 100 });
    await expect(parseApplausePostRequest(post(JSON.stringify({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: {
        increments: [
          { characterId, delta: 100 },
          { characterId: secondId, delta: 1 },
        ],
      },
    })))).resolves.toMatchObject({ ok: false, status: 413 });
  });

  it('takes the character and delta caps from the Applause domain', async () => {
    const write = (increments: Array<{ characterId: number; delta: number }>) => parseApplausePostRequest(post(
      JSON.stringify({ schemaVersion: APPLAUSE_SCHEMA_VERSION, data: { increments } }),
    ));
    const ones = (count: number) => ACTIVE_APPLAUSE_CHARACTERS
      .slice(0, count)
      .map((character) => ({ characterId: character.characterId, delta: 1 }));

    await expect(write(ones(APPLAUSE_MAX_BATCH_CHARACTERS)))
      .resolves.toMatchObject({ ok: true, totalDelta: APPLAUSE_MAX_BATCH_CHARACTERS });
    await expect(write(ones(APPLAUSE_MAX_BATCH_CHARACTERS + 1)))
      .resolves.toEqual({ ok: false, status: 413, code: 'PAYLOAD_TOO_LARGE' });
    await expect(write([{ characterId, delta: APPLAUSE_MAX_BATCH_DELTA }]))
      .resolves.toMatchObject({ ok: true, totalDelta: APPLAUSE_MAX_BATCH_DELTA });
    // One increment above the whole batch cap is malformed, not merely too large.
    await expect(write([{ characterId, delta: APPLAUSE_MAX_BATCH_DELTA + 1 }]))
      .resolves.toEqual({ ok: false, status: 400, code: 'INVALID_REQUEST' });
  });

  it.each([
    ['text/json', undefined],
    ['application/ld+json', undefined],
    ['application/json; charset=gbk', undefined],
    ['application/json', 'gzip'],
  ])('rejects media type %s and encoding %s', async (contentType, encoding) => {
    const headers: Record<string, string> = { 'Content-Type': contentType };
    if (encoding) headers['Content-Encoding'] = encoding;
    const parsed = await parseApplausePostRequest(post('{}', headers));
    expect(parsed).toMatchObject({ ok: false, status: 415, code: 'UNSUPPORTED_MEDIA_TYPE' });
  });

  it('rejects content length before reading and cancels a 4097-byte stream', async () => {
    expect(await parseApplausePostRequest(post('{}', {
      'Content-Type': 'application/json',
      'Content-Length': '4097',
    }))).toMatchObject({ ok: false, status: 413 });

    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(4097));
      },
      cancel() {
        cancelled = true;
      },
    });
    expect(await parseApplausePostRequest(post(body))).toMatchObject({ ok: false, status: 413 });
    expect(cancelled).toBe(true);
  });

  it('rejects invalid UTF-8, shape, duplicate ids and hard limits', async () => {
    expect(await parseApplausePostRequest(post(new Uint8Array([0xff])))).toMatchObject({ ok: false, status: 400 });
    expect(await parseApplausePostRequest(post(JSON.stringify({ schemaVersion: APPLAUSE_SCHEMA_VERSION, data: { increments: [] }, extra: true })))).toMatchObject({ ok: false, status: 400 });
    expect(await parseApplausePostRequest(post(JSON.stringify({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: {
        increments: [{ characterId, delta: 1 }, { characterId, delta: 1 }],
      },
    })))).toMatchObject({ ok: false, status: 400 });
    expect(await parseApplausePostRequest(post(JSON.stringify({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: {
        increments: [
          { characterId, delta: 100 },
          { characterId: ACTIVE_APPLAUSE_CHARACTERS[1].characterId, delta: 1 },
        ],
      },
    })))).toMatchObject({ ok: false, status: 413 });
    expect(await parseApplausePostRequest(post(JSON.stringify({
      schemaVersion: 4,
      data: { increments: [{ characterId, delta: 1 }] },
    })))).toMatchObject({ ok: false, status: 400 });
  });
});

describe('parseApplauseQuotaRequest', () => {
  it('accepts bare and one canonical active character scope', () => {
    expect(parseApplauseQuotaRequest(new Request('https://example.test/quota'))).toEqual({ ok: true });
    expect(parseApplauseQuotaRequest(new Request(
      `https://example.test/quota?characterId=${characterId}`,
    ))).toEqual({ ok: true, characterId });
  });

  it.each([
    '?characterId=02',
    '?characterId=0',
    '?characterId=-1',
    '?characterId=999999999',
    `?characterId=${characterId}&characterId=${characterId}`,
    `?characterId=${characterId}&x=1`,
    '?x=1',
  ])('rejects non-canonical quota scope %s', (query) => {
    expect(parseApplauseQuotaRequest(new Request(`https://example.test/quota${query}`)))
      .toEqual({ ok: false });
  });
});
