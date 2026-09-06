// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createAuthoringGuideTool } from './authoring-guide-tool';

const guide = '# 道渊 MOD 创作指南\n\n[字段参考](/workshop/mvu-fields.md)\n';
const invocation = () => ({ signal: new AbortController().signal });

describe('MOD authoring guide tool', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reads the fixed same-origin document verbatim without expanding its references', async () => {
    const fetchDocument = vi.fn(async () => new Response(guide, {
      headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
    }));
    vi.stubGlobal('fetch', fetchDocument);
    const context = invocation();

    await expect(createAuthoringGuideTool().execute({}, context)).resolves.toEqual({
      schemaVersion: 1,
      ok: true,
      data: { markdown: guide },
    });
    expect(fetchDocument).toHaveBeenCalledExactlyOnceWith(
      new URL('/workshop/authoring-guide.md', window.location.origin),
      expect.objectContaining({
        credentials: 'same-origin',
        redirect: 'error',
        cache: 'no-store',
        headers: { Accept: 'text/markdown' },
        signal: context.signal,
      }),
    );
  });

  it.each([
    ['login HTML', () => new Response('<html>登录</html>', {
      headers: { 'Content-Type': 'text/html' },
    })],
    ['unavailable document', () => new Response('Not found', { status: 404 })],
    ['empty document', () => new Response('  ', {
      headers: { 'Content-Type': 'text/markdown' },
    })],
    ['different final URL', () => {
      const response = new Response(guide, {
        headers: { 'Content-Type': 'text/markdown' },
      });
      Object.defineProperty(response, 'url', { value: 'https://other.example/guide.md' });
      return response;
    }],
  ] as const)('rejects %s instead of returning it as a guide', async (_name, response) => {
    vi.stubGlobal('fetch', vi.fn(async () => response()));

    await expect(createAuthoringGuideTool().execute({}, invocation())).resolves.toMatchObject({
      ok: false,
      error: { code: 'AUTHORING_GUIDE_UNAVAILABLE' },
    });
  });

  it('does not request a document when invocation has already been cancelled', async () => {
    const fetchDocument = vi.fn();
    vi.stubGlobal('fetch', fetchDocument);
    const controller = new AbortController();
    controller.abort();

    await expect(createAuthoringGuideTool().execute({}, {
      signal: controller.signal,
    })).resolves.toMatchObject({ ok: false, error: { code: 'INVOCATION_ABORTED' } });
    expect(fetchDocument).not.toHaveBeenCalled();
  });
});
