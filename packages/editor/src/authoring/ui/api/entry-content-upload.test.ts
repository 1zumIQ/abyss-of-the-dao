import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';

import { nextWakeUp } from '../__fixtures__/virtual-clock-wake-ups';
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

/** The server asks for a retry after 3 seconds, unlike the client's 1-second default. */
const busy = () => json({
  schemaVersion: 1,
  data: { code: 'PRIVATE_RESOURCE_BUSY', message: 'An equal resource is still being stored or deleted; retry shortly' },
}, { status: 409, headers: { 'Content-Type': 'application/json', 'Retry-After': '3' } });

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

let test: TestRunner;

beforeEach(() => {
  test = makeTestRunner();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await test.dispose();
});

/** Moves the clock to each retry as it is scheduled and returns the delays the retries waited. */
async function retryDelays(retries: number): Promise<number[]> {
  const delays: number[] = [];
  for (let retry = 0; retry < retries; retry += 1) {
    const delay = await nextWakeUp(test.runner);
    delays.push(delay);
    await test.advance(delay);
  }
  return delays;
}

describe('prepareEntryContent', () => {
  it('repeats an upload under a new intent after the delay the busy answer asks for', async () => {
    const fetchMock = routedFetch([busy, uploaded]);
    const prepared = prepareEntryContent(input, { runner: test.runner });
    await nextWakeUp(test.runner);

    await test.advance(2_999);
    const beginsBeforeDue = begins(fetchMock);
    await test.advance(1);

    await expect(prepared).resolves.toMatchObject({ uploadIntentId, uploaded: { reused: true } });
    expect({ beginsBeforeDue, begins: begins(fetchMock) }).toEqual({ beginsBeforeDue: 1, begins: 2 });
  });

  it('waits the delay each busy answer asks for', async () => {
    routedFetch([busy, busy, uploaded]);
    const prepared = prepareEntryContent(input, { runner: test.runner });

    const delays = await retryDelays(2);

    await expect(prepared).resolves.toMatchObject({ uploadIntentId });
    expect(delays).toEqual([3_000, 3_000]);
  });

  it('reports busy once the object has not settled after its attempts', async () => {
    const fetchMock = routedFetch([busy]);
    const prepared = prepareEntryContent(input, { runner: test.runner });
    const outcome = expect(prepared).rejects.toMatchObject({ code: 'PRIVATE_RESOURCE_BUSY' });

    await retryDelays(7);

    await outcome;
    expect(begins(fetchMock)).toBe(8);
  });

  it('does not repeat any other failure', async () => {
    const fetchMock = routedFetch([() => json({
      schemaVersion: 1,
      data: { code: 'ENTRY_CONTENT_INVALID', message: 'The entry content is invalid' },
    }, { status: 422 })]);
    await expect(prepareEntryContent(input, { runner: test.runner })).rejects.toMatchObject({ code: 'ENTRY_CONTENT_INVALID' });
    expect(begins(fetchMock)).toBe(1);
  });
});
