// @vitest-environment node

import { afterEach, describe, expect, it, vi } from 'vitest';

import { WikiDatasetNotListedError, WikiDatasetUnavailableError } from '@daoyuan/data/dataset-reader';

import { catalogRequestUnavailability, markCatalogRequestUnavailable } from './request-scope';
import {
  isWikiDatasetUnavailableError,
  serveCatalogRequest,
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

afterEach(() => {
  vi.restoreAllMocks();
});

describe('unusable published bytes', () => {
  it('are recognised anywhere in the cause chain, also by name after serialization', () => {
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
    const response = await serveCatalogRequest(documentRequest('/changelog'), async () => {
      markCatalogRequestUnavailable('failure-2');
      return new Response('framework error page', { status: 500 });
    });
    expectRetryable(response);
    expect(response.headers.get('X-DaoYuan-Failure-Id')).toBe('failure-2');
    expect(await response.text()).toContain('Temporarily unavailable');
  });

  it('keep responses that did not fail, and failures of unmarked requests', async () => {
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
  });

  it('answer the reader error escaping the framework, reporting it only when no hook did', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const escaped = await serveCatalogRequest(new Request('https://wiki.example/sitemap.xml'), async () => {
      throw new Error('sitemap failed', { cause: unusable() });
    });
    expectRetryable(escaped);
    expect(logged).toHaveBeenCalledTimes(1);
    const record = JSON.parse(String(logged.mock.calls[0]![0])) as Record<string, unknown>;
    expect(record).toMatchObject({ event: 'wiki_dataset_unavailable', path: '/sitemap.xml' });
    expect(escaped.headers.get('X-DaoYuan-Failure-Id')).toBe(record.failureId);

    const reported = await serveCatalogRequest(new Request('https://wiki.example/sitemap.xml'), async () => {
      markCatalogRequestUnavailable('failure-3');
      throw unusable();
    });
    expectRetryable(reported);
    expect(reported.headers.get('X-DaoYuan-Failure-Id')).toBe('failure-3');
    expect(logged).toHaveBeenCalledTimes(1);

    const failure = new Error('unrelated');
    await expect(serveCatalogRequest(documentRequest('/v55'), async () => {
      throw failure;
    })).rejects.toBe(failure);
  });

  it('keep each request in its own scope', async () => {
    await serveCatalogRequest(documentRequest('/v55'), async () => {
      markCatalogRequestUnavailable('first');
      markCatalogRequestUnavailable('second');
      expect(catalogRequestUnavailability()).toEqual({ failureId: 'first' });
      return new Response(null);
    });
    await serveCatalogRequest(documentRequest('/v55'), async () => {
      expect(catalogRequestUnavailability()).toBeNull();
      return new Response(null);
    });
    markCatalogRequestUnavailable('outside');
    expect(catalogRequestUnavailability()).toBeNull();
  });
});
