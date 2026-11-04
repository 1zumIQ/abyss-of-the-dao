import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { prepareEntryContent } from './entry-content-upload';

const uploadIntentId = '019f7920-0000-7000-8000-000000000002';

function json(body: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
}

const begun = () => json({
  schemaVersion: 1,
  data: {
    uploadIntentId,
    status: 'reserved',
    uploadDeadlineAt: '2026-11-04T01:00:00.000Z',
    maximumSizeInBytes: 1024,
    mediaType: 'application/json',
  },
});

const busy = () => json({
  schemaVersion: 1,
  data: { code: 'PRIVATE_RESOURCE_BUSY', message: 'An equal resource is still being stored or deleted; retry shortly' },
}, { status: 409, headers: { 'Content-Type': 'application/json', 'Retry-After': '1' } });

const uploaded = () => json({
  schemaVersion: 1,
  data: {
    uploadIntentId,
    status: 'ready',
    resourceKind: 'regex',
    blobId: `sha256:${'a'.repeat(64)}`,
    byteLength: 2,
    reused: true,
    seed: { name: 'Snow', enabled: true, localId: null },
  },
});

const input = { draftId: '019f7920-0000-7000-8000-000000000001', resourceKind: 'regex', nativeJson: '{}' } as const;

function routedFetch(contentResponses: readonly (() => Response)[]) {
  let contentAttempt = 0;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/content')) return contentResponses[Math.min(contentAttempt++, contentResponses.length - 1)]!();
    if (url.endsWith('/cancel')) return json({}, { status: 409 });
    expect(init?.method).toBe('POST');
    return begun();
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const begins = (fetchMock: ReturnType<typeof routedFetch>) => fetchMock.mock.calls
  .filter(([url]) => url.endsWith('/entry-content/upload-intents')).length;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('prepareEntryContent', () => {
  it('repeats an upload under a new intent while an equal object settles', async () => {
    const fetchMock = routedFetch([busy, busy, uploaded]);
    const prepared = prepareEntryContent(input);
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(prepared).resolves.toMatchObject({ uploadIntentId, uploaded: { reused: true } });
    expect(begins(fetchMock)).toBe(3);
  });

  it('reports busy once the object has not settled after its attempts', async () => {
    const fetchMock = routedFetch([busy]);
    const prepared = prepareEntryContent(input);
    const outcome = expect(prepared).rejects.toMatchObject({ code: 'PRIVATE_RESOURCE_BUSY' });
    await vi.advanceTimersByTimeAsync(10_000);
    await outcome;
    expect(begins(fetchMock)).toBe(8);
  });

  it('does not repeat any other failure', async () => {
    const fetchMock = routedFetch([() => json({
      schemaVersion: 1,
      data: { code: 'ENTRY_CONTENT_INVALID', message: 'The entry content is invalid' },
    }, { status: 422 })]);
    await expect(prepareEntryContent(input)).rejects.toMatchObject({ code: 'ENTRY_CONTENT_INVALID' });
    expect(begins(fetchMock)).toBe(1);
  });
});
