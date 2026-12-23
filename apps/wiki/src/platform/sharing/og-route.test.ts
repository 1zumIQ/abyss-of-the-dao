import { describe, expect, it, vi } from 'vitest';
import { wikiAvatarUrl } from './og-assets';
import { createOgHandler } from './og';
import { characterPrimaryPortraitFor } from '@daoyuan/content/character/domain';
import type { ShareReader } from '@daoyuan/sharing/server';
import { wikiCatalog } from '@/platform/catalog';

describe('OG route', () => {
  it.each(['latest', 'bad'])('rejects direct OG version %s', async (version) => {
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const rendered: unknown[] = [];
    const handler = createTestHandler(rendered);

    const response = await handler.GET(new Request(`https://example.test/api/og?name=林若悠&version=${version}`));

    expect(response.status).toBe(400);
    expect(await response.text()).toBe('Invalid version');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
    expect(rendered).toHaveLength(0);
    expect(warnings.mock.calls.map(([line]) => JSON.parse(String(line)) as unknown)).toEqual([
      { app: 'wiki', event: 'share_og_rejected', failureId: expect.any(String), operation: 'render_share_og', reason: 'invalid_version' },
    ]);
    warnings.mockRestore();
  });

  it.each([
    ['name=林若悠', 'missing_version', 'Version is required'],
    // What a client that copies the page's markup without decoding it asks for.
    ['name=林若悠&amp;version=v51', 'missing_version', 'Version is required'],
    ['version=v51', 'missing_name', 'Name is required'],
  ])('rejects the incomplete direct OG request %s and records only what it lacks', async (query, reason, body) => {
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const handler = createTestHandler();

    const response = await handler.GET(new Request(`https://example.test/api/og?${query}`));

    expect(response.status).toBe(400);
    expect(await response.text()).toBe(body);
    expect(warnings.mock.calls.map(([line]) => JSON.parse(String(line)) as unknown)).toEqual([
      { app: 'wiki', event: 'share_og_rejected', failureId: expect.any(String), operation: 'render_share_og', reason },
    ]);
    warnings.mockRestore();
  });

  it('renders direct concrete OG requests from the generated dataset', async () => {
    const rendered: unknown[] = [];

    const handler = createTestHandler(rendered);

    const response = await handler.GET(new Request('https://example.test/api/og?name=林若悠&version=v51'));

    expect(response.status).toBe(200);
    expect(collectText(rendered[0])).toContain('林若悠');
    expect(collectImageSources(rendered[0])).toContain('data:image/png;base64,test');
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=0, must-revalidate');
    expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toBe('public, s-maxage=3600');
  });

  it('keeps missing characters out of browser and CDN caches', async () => {
    const handler = createTestHandler();

    const response = await handler.GET(
      new Request('https://example.test/api/og?name=不存在的角色&version=v51'),
    );

    expect(response.status).toBe(404);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
  });

  it('keeps rendering failures out of browser and CDN caches', async () => {
    const error = new Error('font origin unavailable');
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    class FakeImageResponse extends Response {
      constructor(_element: unknown, options: ImageResponseOptions) {
        super('image', { status: 200, headers: options.headers });
      }
    }
    const handler = createOgHandler({
      ImageResponse: FakeImageResponse,
      wikiAvatarUrl: 'data:image/png;base64,test',
      async loadFonts() {
        throw error;
      },
    });

    try {
      const response = await handler.GET(
        new Request('https://example.test/api/og?name=林若悠&version=v51'),
      );

      expect(response.status).toBe(500);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
      expect(log).toHaveBeenCalledOnce();
      expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toMatchObject({
        event: 'wiki_share_og_failure',
        failureId: response.headers.get('X-DaoYuan-Failure-Id'),
        stage: 'sharing.og.load-fonts',
      });
    } finally {
      log.mockRestore();
    }
  });

  it('uses the generated JPEG OG portrait instead of the WebP gallery portrait', async () => {
    const rendered: unknown[] = [];
    const handler = createTestHandler(rendered);

    const response = await handler.GET(new Request('https://example.test/api/og?name=小D&version=v51'));
    const imageSources = collectImageSources(rendered[0]);

    expect(response.status).toBe(200);
    expect(imageSources).toEqual(expect.arrayContaining([
      expect.stringMatching(/\/characters\/images\/v1\/%E5%B0%8FD\.og\.[a-f0-9]{10}\.jpg$/),
    ]));
    expect(imageSources.some((src) => src.includes('/characters/images/') && src.endsWith('.webp'))).toBe(false);
  });

  it('uses female OG portraits for direct portrait=female requests when available', async () => {
    const rendered: unknown[] = [];
    const handler = createTestHandler(rendered);
    const character = await wikiCatalog.findDatasetCharacterByName('v52', '韩立');
    if (!character) throw new Error('Expected 韩立 in v52 dataset');

    const response = await handler.GET(new Request('https://example.test/api/og?name=%E9%9F%A9%E7%AB%8B&version=v52&portrait=female'));
    const expectedImageUrl = new URL(
      characterPrimaryPortraitFor(character, 'female')?.og.url ?? '',
      'https://example.test',
    ).toString();

    expect(response.status).toBe(200);
    expect(collectImageSources(rendered[0])).toContain(expectedImageUrl);
  });

  it('uses female OG portraits from stored short-share payloads when available', async () => {
    const rendered: unknown[] = [];
    const handler = createTestHandler(rendered, {
      async get() {
        return {
          name: '韩立',
          version: 'v52',
          rev: 1,
          portrait: 'female',
          createdAt: '2026-06-10T00:00:00.000Z',
        };
      },
    });
    const character = await wikiCatalog.findDatasetCharacterByName('v52', '韩立');
    if (!character) throw new Error('Expected 韩立 in v52 dataset');

    const response = await handler.GET(new Request('https://example.test/api/og?share=portrait123'));
    const expectedImageUrl = new URL(
      characterPrimaryPortraitFor(character, 'female')?.og.url ?? '',
      'https://example.test',
    ).toString();

    expect(response.status).toBe(200);
    expect(collectImageSources(rendered[0])).toContain(expectedImageUrl);
  });

  it('loads CDN CJK fonts from the provider-selected origin and caches them in memory', async () => {
    const fetchCalls: string[] = [];
    vi.stubEnv('DAOYUAN_FONT_ORIGIN', 'https://fonts.example');
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      fetchCalls.push(url);
      if (url.startsWith('https://fonts.example/fonts/') && url.includes('noto-sans-sc')) {
        return new Response(new Uint8Array([0, 1, 2, 3]).buffer);
      }
      throw new Error(`Unexpected fetch call in test: ${url}`);
    }));

    try {
      const rendered: unknown[] = [];
      const options: ImageResponseOptions[] = [];
      const handler = createTestHandlerWithDefaultFonts(rendered, options);

      // First run: fetches fonts from the configured origin
      const response = await handler.GET(new Request('https://example.test/api/og?name=林若悠&version=v51'));

      expect(response.status).toBe(200);
      expect(collectText(rendered[0])).toContain('林若悠');
      expect(options[0]?.fonts).toEqual(expect.arrayContaining([
        expect.objectContaining({
          name: 'Noto Sans SC',
          data: expect.any(ArrayBuffer),
          style: 'normal',
        }),
      ]));
      expect(fetchCalls).toEqual([
        'https://fonts.example/fonts/noto-sans-sc-chinese-simplified-400-normal.woff',
        'https://fonts.example/fonts/noto-sans-sc-chinese-simplified-700-normal.woff',
        'https://fonts.example/fonts/noto-sans-sc-chinese-simplified-900-normal.woff',
      ]);

      // Second run: should use cached fonts, fetch should not be called again
      const response2 = await handler.GET(new Request('https://example.test/api/og?name=林若悠&version=v51'));
      expect(response2.status).toBe(200);
      expect(fetchCalls.length).toBe(3);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it('retries the font origin after a failed default font load', async () => {
    let fontStatus = 503;
    let fontRequests = 0;
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubEnv('DAOYUAN_FONT_ORIGIN', 'https://fonts.example');
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (!url.startsWith('https://fonts.example/fonts/')) throw new Error(`Unexpected fetch call in test: ${url}`);
      fontRequests += 1;
      return new Response(new Uint8Array([0, 1, 2, 3]).buffer, { status: fontStatus });
    }));

    try {
      // A fresh module instance, so the font cache starts empty as in a new isolate.
      vi.resetModules();
      const { createOgHandler: createFreshOgHandler } = await import('./og');
      const options: ImageResponseOptions[] = [];
      class FakeImageResponse extends Response {
        constructor(_element: unknown, imageOptions: ImageResponseOptions) {
          options.push(imageOptions);
          super('image', { status: 200, headers: imageOptions.headers });
        }
      }
      const handler = createFreshOgHandler({
        ImageResponse: FakeImageResponse,
        wikiAvatarUrl: 'data:image/png;base64,test',
      });
      const request = (name: string) => new Request(`https://example.test/api/og?name=${name}&version=v51`);

      const failed = await handler.GET(request('林若悠'));
      expect(failed.status).toBe(500);
      expect(failed.headers.get('Cache-Control')).toBe('no-store');
      expect(failed.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
      expect(fontRequests).toBe(3);

      fontStatus = 200;
      const recovered = await Promise.all([handler.GET(request('林若悠')), handler.GET(request('晏青'))]);
      expect(recovered.map((response) => response.status)).toEqual([200, 200]);
      expect(options[0]?.fonts).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: 'Noto Sans SC', data: expect.any(ArrayBuffer) }),
      ]));
      // Concurrent and later renders share the successful load.
      expect((await handler.GET(request('林若悠'))).status).toBe(200);
      expect(fontRequests).toBe(6);
    } finally {
      log.mockRestore();
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it('imports the wiki icon as an inline data URL for protected previews', () => {
    expect(wikiAvatarUrl).toMatch(/^data:image\/png;base64,/);
  });

  it('keeps inline wiki icons out of request-origin fetch paths', async () => {
    const rendered: unknown[] = [];
    const handler = createTestHandler(rendered, undefined, wikiAvatarUrl);

    const response = await handler.GET(new Request('https://example.test/api/og?name=林若悠&version=v51'));

    expect(response.status).toBe(200);
    expect(collectImageSources(rendered[0])).toContain(wikiAvatarUrl);
    expect(collectImageSources(rendered[0]).some((src) => src.startsWith('https://example.test/_next/static/'))).toBe(false);
  });

  it('renders a retained short share using its stored fields and defaults', async () => {
    const rendered: unknown[] = [];
    const handler = createTestHandler(rendered, {
      async get() {
        return {
          name: '林若悠',
          version: 'v51',
          rev: 1,
          createdAt: '2026-06-10T00:00:00.000Z',
        };
      },
    });

    const response = await handler.GET(new Request(
      'https://example.test/api/og?share=legacy123&version=bad&rev=2&message=query-message&fragment=query-fragment',
    ));
    const renderedText = collectText(rendered[0]);

    expect(response.status).toBe(200);
    expect(renderedText).toContain('林若悠');
    expect(renderedText).not.toContain('query-message');
    expect(renderedText).not.toContain('query-fragment');
  });

  it('renders an expired share fallback when the short-link payload is missing', async () => {
    const rendered: unknown[] = [];
    const handler = createTestHandler(rendered, {
      async get() {
        return null;
      },
    });

    const response = await handler.GET(new Request('https://example.test/api/og?share=expired1'));
    const renderedText = collectText(rendered[0]);
    const imageSources = collectImageSources(rendered[0]);

    expect(response.status).toBe(200);
    expect(renderedText).toContain("Share expired");
    expect(renderedText).toContain('Visit DaoYuan WIKI');
    expect(imageSources).toContain('data:image/png;base64,test');
  });

  it.each([
    ['a padded name', '%20%E6%9E%97%E8%8B%A5%E6%82%A0%20', 200],
    ['a blank name', '%20', 404],
  ])('looks %s up trimmed', async (_case, name, status) => {
    const response = await createTestHandler().GET(new Request(`https://example.test/api/og?name=${name}&version=v51`));
    expect(response.status).toBe(status);
  });

  it('preserves plus, message, and fragment normalization for direct requests', async () => {
    const rendered: unknown[] = [];
    const handler = createTestHandler(rendered);

    const response = await handler.GET(
      new Request(
        'https://example.test/api/og?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v51&message=A%2BB&fragment=%E8%BA%AB%E4%BB%BD%EF%BC%9A%E7%8E%89%E7%81%B5%E5%AE%AB%E5%9C%A3%E5%A5%B3&rev=1',
      ),
    );
    const renderedText = collectText(rendered[0]);

    expect(response.status).toBe(200);
    expect(renderedText).toContain('A+B');
    expect(renderedText).toContain('身份：玉灵宫圣女');
  });

});

function createTestHandler(
  rendered: unknown[] = [],
  store: ShareReader = {
    async get() {
      return null;
    },
  },
  wikiAvatarUrl = 'data:image/png;base64,test',
) {
  class FakeImageResponse extends Response {
    constructor(element: unknown, options: ImageResponseOptions) {
      rendered.push(element);
      super('image', { status: 200, headers: options.headers });
    }
  }

  return createOgHandler({
    ImageResponse: FakeImageResponse,
    wikiAvatarUrl,
    store,
    async loadFonts() {
      return [
        {
          name: 'Noto Sans SC',
          data: new ArrayBuffer(1),
          weight: 400,
          style: 'normal',
        },
      ];
    },
  });
}

function createTestHandlerWithDefaultFonts(
  rendered: unknown[] = [],
  imageOptions: ImageResponseOptions[] = [],
) {
  class FakeImageResponse extends Response {
    constructor(element: unknown, options: ImageResponseOptions) {
      rendered.push(element);
      imageOptions.push(options);
      super('image', { status: 200, headers: options.headers });
    }
  }

  return createOgHandler({
    ImageResponse: FakeImageResponse,
    wikiAvatarUrl: 'data:image/png;base64,test',
  });
}

type ImageResponseOptions = {
  width: number;
  height: number;
  headers?: Record<string, string>;
  fonts?: Array<{
    name: string;
    data: ArrayBuffer;
    weight?: number;
    style?: string;
  }>;
};

function collectText(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (!value || typeof value !== 'object') return '';
  if (Array.isArray(value)) return value.map(collectText).join('');
  const node = value as {
    props?: {
      children?: unknown;
      lines?: Array<{ text?: unknown }>;
      visualLines?: Array<{ segments?: Array<{ text?: unknown }> }>;
    };
  };
  const lineText = node.props?.lines?.map((line) => collectText(line.text)).join('') ?? '';
  const visualLineText = node.props?.visualLines
    ?.flatMap((line) => line.segments ?? [])
    .map((segment) => collectText(segment.text))
    .join('') ?? '';
  return `${lineText}${visualLineText}${collectText(node.props?.children)}`;
}

function collectImageSources(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  if (Array.isArray(value)) return value.flatMap(collectImageSources);
  const node = value as { type?: unknown; props?: { src?: unknown; children?: unknown } };
  const ownSources = node.type === 'img' && typeof node.props?.src === 'string' ? [node.props.src] : [];
  return ownSources.concat(collectImageSources(node.props?.children));
}
