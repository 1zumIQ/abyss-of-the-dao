// @vitest-environment node

import { afterEach, describe, expect, it, vi } from 'vitest';

import { WikiDatasetNotListedError, WikiDatasetUnavailableError } from '@daoyuan/data/dataset-reader';

import { catalogRequestUnavailability, markCatalogRequestUnavailable } from './request-scope';
import {
  isWikiDatasetUnavailableError,
  serveCatalogRequest,
  wikiDatasetUnavailability,
  wikiDatasetUnavailableResponse,
} from './unavailable';

const unusable = () => new WikiDatasetUnavailableError('Missing published value wiki:current', { key: 'wiki:current' });

function documentRequest(path: string, headers: Record<string, string> = {}, method = 'GET'): Request {
  return new Request(`https://wiki.example${path}`, {
    method,
    headers: { Accept: 'text/html,application/xhtml+xml', ...headers },
  });
}

function expectRetryable(response: Response) {
  expect(response.status).toBe(503);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(response.headers.get('CDN-Cache-Control')).toBe('no-store');
  expect(response.headers.get('Retry-After')).toBe('60');
}

/** The JSON records written to one console level from here on. */
function captureRecords(level: 'error' | 'warn'): () => Record<string, unknown>[] {
  const spy = vi.spyOn(console, level).mockImplementation(() => undefined);
  return () => spy.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('unusable published bytes', () => {
  it('are recognised anywhere in the cause chain, also by name after serialization', () => {
    expect(wikiDatasetUnavailability(unusable())).toEqual({ key: 'wiki:current' });
    expect(wikiDatasetUnavailability({ name: 'WikiDatasetUnavailableError', message: 'serialized' })).toEqual({});
    expect(wikiDatasetUnavailability(new Error('other'))).toBeNull();
    expect(isWikiDatasetUnavailableError(unusable())).toBe(true);
    expect(isWikiDatasetUnavailableError(new Error('render failed', { cause: new Error('load', { cause: unusable() }) })))
      .toBe(true);
    expect(isWikiDatasetUnavailableError({ name: 'WikiDatasetUnavailableError', message: 'serialized' })).toBe(true);
    expect(isWikiDatasetUnavailableError(new WikiDatasetNotListedError('builtin:v55'))).toBe(false);
    expect(isWikiDatasetUnavailableError(new Error('other'))).toBe(false);
    expect(isWikiDatasetUnavailableError('WikiDatasetUnavailableError')).toBe(false);
    expect(isWikiDatasetUnavailableError(undefined)).toBe(false);

    const cyclic = new Error('cyclic') as Error & { cause?: unknown };
    cyclic.cause = cyclic;
    expect(isWikiDatasetUnavailableError(cyclic)).toBe(false);
  });

  it('answer a document with a small uncached page in the request locale', async () => {
    const english = wikiDatasetUnavailableResponse(documentRequest('/v55'), 'failure-1');
    expectRetryable(english);
    expect(english.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(english.headers.get('X-DaoYuan-Failure-Id')).toBe('failure-1');
    const page = await english.text();
    expect(page).toContain('<html lang="en">');
    expect(page).toContain('<meta name="robots" content="noindex">');
    expect(page).toContain('Temporarily unavailable');

    const chinese = wikiDatasetUnavailableResponse(documentRequest('/v55', { cookie: 'daoyuan.locale=zh' }));
    expect(chinese.headers.get('Content-Language')).toBe('zh');
    expect(await chinese.text()).toContain('<html lang="zh">');
    expect(chinese.headers.has('X-DaoYuan-Failure-Id')).toBe(false);

    const head = wikiDatasetUnavailableResponse(documentRequest('/zh/v55', {}, 'HEAD'));
    expectRetryable(head);
    expect(head.body).toBeNull();
  });

  it('answer RSC payloads and resources with an empty body', async () => {
    for (const request of [
      documentRequest('/v55', { RSC: '1' }),
      documentRequest('/v55.rsc'),
      new Request('https://wiki.example/api/v1/catalog/v55/fortunes/descriptions', { headers: { Accept: '*/*' } }),
      new Request('https://wiki.example/sitemap.xml'),
    ]) {
      const response = wikiDatasetUnavailableResponse(request);
      expectRetryable(response);
      expect(response.headers.has('Content-Type')).toBe(false);
      expect(await response.text()).toBe('');
    }
  });
});

describe('catalog requests', () => {
  it('answer a failed response of a marked request with the 503 and its failure ID', async () => {
    const answered = captureRecords('warn');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.UTC(2026, 10, 18, 22, 4, 5));
    const response = await serveCatalogRequest(documentRequest('/changelog'), async () => {
      // The reader gave up after a slow read.
      vi.setSystemTime(Date.UTC(2026, 10, 18, 22, 4, 28, 235));
      markCatalogRequestUnavailable({ failureId: 'failure-2', key: `wiki:entry:${'e'.repeat(64)}` });
      return new Response('framework error page', { status: 500 });
    });
    expectRetryable(response);
    expect(response.headers.get('X-DaoYuan-Failure-Id')).toBe('failure-2');
    expect(await response.text()).toContain('Temporarily unavailable');
    // One record per 503, naming the kind of value that was unusable.
    expect(answered()).toEqual([{
      event: 'wiki_dataset_unavailable',
      failureId: 'failure-2',
      method: 'GET',
      path: '/changelog',
      resource: 'entry',
      key: `wiki:entry:${'e'.repeat(64)}`,
      elapsedMs: 23_235,
    }]);
  });

  it('keep responses that did not fail, and failures of unmarked requests', async () => {
    const answered = captureRecords('warn');
    const streamed = await serveCatalogRequest(documentRequest('/v55'), async () => {
      markCatalogRequestUnavailable();
      return new Response('shell', { status: 200 });
    });
    expect(streamed.status).toBe(200);
    expect(await streamed.text()).toBe('shell');

    const notFound = await serveCatalogRequest(documentRequest('/v55/characters/nobody'), async () => {
      markCatalogRequestUnavailable();
      return new Response('missing', { status: 404 });
    });
    expect(notFound.status).toBe(404);

    const other = await serveCatalogRequest(documentRequest('/v55'), async () => new Response(null, { status: 500 }));
    expect(other.status).toBe(500);
    expect(answered()).toEqual([]);
  });

  it('answer the reader error escaping the framework, reporting it only when no hook did', async () => {
    const reports = captureRecords('error');
    const answered = captureRecords('warn');

    const escaped = await serveCatalogRequest(new Request('https://wiki.example/sitemap.xml'), async () => {
      throw new Error('sitemap failed', { cause: unusable() });
    });
    expectRetryable(escaped);
    expect(reports()).toMatchObject([{ event: 'wiki_request_failure', path: '/sitemap.xml' }]);
    const failureId = reports()[0]!.failureId;
    expect(escaped.headers.get('X-DaoYuan-Failure-Id')).toBe(failureId);
    expect(answered()).toMatchObject([{ event: 'wiki_dataset_unavailable', failureId, resource: 'pointer' }]);

    const reported = await serveCatalogRequest(new Request('https://wiki.example/sitemap.xml'), async () => {
      markCatalogRequestUnavailable({ failureId: 'failure-3' });
      throw unusable();
    });
    expectRetryable(reported);
    expect(reported.headers.get('X-DaoYuan-Failure-Id')).toBe('failure-3');
    expect(reports()).toHaveLength(1);
    // The hook's report named no key; the escaped error still does.
    expect(answered()[1]).toMatchObject({ failureId: 'failure-3', resource: 'pointer' });

    const failure = new Error('unrelated');
    await expect(serveCatalogRequest(documentRequest('/v55'), async () => {
      throw failure;
    })).rejects.toBe(failure);
    expect(answered()).toHaveLength(2);
  });

  it('keep each request in its own scope', async () => {
    await serveCatalogRequest(documentRequest('/v55'), async () => {
      markCatalogRequestUnavailable({ failureId: 'first' });
      markCatalogRequestUnavailable({ failureId: 'second' });
      expect(catalogRequestUnavailability()).toEqual({ failureId: 'first' });
      return new Response(null);
    });
    await serveCatalogRequest(documentRequest('/v55'), async () => {
      expect(catalogRequestUnavailability()).toBeNull();
      return new Response(null);
    });
    markCatalogRequestUnavailable({ failureId: 'outside' });
    expect(catalogRequestUnavailability()).toBeNull();
  });
});
