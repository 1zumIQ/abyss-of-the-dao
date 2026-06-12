import { afterEach, describe, expect, it, vi } from 'vitest';
import { LEGACY_SHARE_VERSION_KEY } from '../../shared/version';
import { createOgHandler } from './og-render';

const routeImageResponseState = vi.hoisted(() => ({
  rendered: [] as unknown[],
}));

vi.mock('next/og', () => ({
  ImageResponse: class FakeRouteImageResponse extends Response {
    constructor(element: unknown) {
      routeImageResponseState.rendered.push(element);
      super('image', { status: 200 });
    }
  },
}));

describe('edge OG route', () => {
  afterEach(() => {
    routeImageResponseState.rendered = [];
    vi.unstubAllGlobals();
  });

  it('rejects direct latest OG requests', async () => {
    const handler = createTestHandler();

    const response = await handler.GET(new Request('https://example.test/api/og?name=林若悠&version=latest'));

    expect(response.status).toBe(400);
    expect(await response.text()).toBe('Invalid version');
  });

  it('rejects direct OG requests without a version', async () => {
    const handler = createTestHandler();

    const response = await handler.GET(new Request('https://example.test/api/og?name=林若悠'));

    expect(response.status).toBe(400);
    expect(await response.text()).toBe('Version is required');
  });

  it('renders direct concrete OG requests from edge data', async () => {
    const rendered: unknown[] = [];
    stubEdgeCharacterFetch();

    const handler = createTestHandler(rendered);

    const response = await handler.GET(new Request('https://example.test/api/og?name=林若悠&version=v51'));

    expect(response.status).toBe(200);
    expect(collectText(rendered[0])).toContain('林若悠');
    expect(collectImageSources(rendered[0])).toContain('data:image/png;base64,test');
  });

  it('resolves relative static wiki icon imports against the request origin', async () => {
    const rendered: unknown[] = [];
    stubEdgeCharacterFetch();
    const handler = createTestHandler(rendered, undefined, '/_next/static/media/icon-192.png');

    const response = await handler.GET(new Request('https://example.test/api/og?name=林若悠&version=v51'));

    expect(response.status).toBe(200);
    expect(collectImageSources(rendered[0])).toContain('https://example.test/_next/static/media/icon-192.png');
  });

  it('uses the legacy concrete version when a stored share payload has no version', async () => {
    const rendered: unknown[] = [];
    const fetchMock = stubEdgeCharacterFetch();
    const handler = createTestHandler(rendered, {
      async get() {
        return {
          schemaVersion: 1,
          name: '林若悠',
          createdAt: '2026-06-10T00:00:00.000Z',
        };
      },
    });

    const response = await handler.GET(new Request('https://example.test/api/og?share=legacy123'));

    expect(response.status).toBe(200);
    expect(collectText(rendered[0])).toContain('林若悠');
    expect(fetchMock).toHaveBeenCalledWith(
      `https://example.test/edge-data/${LEGACY_SHARE_VERSION_KEY}/index.json`,
      expect.any(Object),
    );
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
    expect(renderedText).toContain('分享已过期');
    expect(renderedText).toContain('进入《道渊》人物小全首页');
    expect(imageSources).toContain('data:image/png;base64,test');
  });

  it('preserves plus, message, and fragment normalization for direct requests', async () => {
    const rendered: unknown[] = [];
    stubEdgeCharacterFetch({
      rawText: ['身份：玉灵宫圣女', '性格：清冷而坚定', '技艺：剑道通明'].join('\n'),
    });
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

  it('wires the Next route wrapper to the static wiki icon import', async () => {
    stubEdgeCharacterFetch();
    const route = await import('../app/api/og/route');

    const response = await route.GET(new Request('https://example.test/api/og?name=林若悠&version=v51'));

    expect(route.runtime).toBe('edge');
    expect(response.status).toBe(200);
    expect(collectImageSources(routeImageResponseState.rendered[0])).toContain('data:image/png;base64,test');
  });
});

function createTestHandler(
  rendered: unknown[] = [],
  store: { get(id: string): Promise<any> } = {
    async get() {
      return null;
    },
  },
  wikiAvatarUrl = 'data:image/png;base64,test',
) {
  class FakeImageResponse extends Response {
    constructor(element: unknown) {
      rendered.push(element);
      super('image', { status: 200 });
    }
  }

  return createOgHandler({
    ImageResponse: FakeImageResponse as any,
    wikiAvatarUrl,
    store,
  });
}

function stubEdgeCharacterFetch(overrides: Record<string, unknown> = {}) {
  const fetchMock = vi.fn(async (input: string | URL) => {
    const url = String(input);
    if (url.endsWith('/edge-data/v51/index.json')) {
      return Response.json({
        schemaVersion: 1,
        sourceVersion: 'v51',
        generatedAt: '2026-06-08T00:00:00.000Z',
        characters: [{ id: 1, name: '林若悠', aliases: [] }],
      });
    }
    if (url.endsWith('/edge-data/v51/characters/1.json')) {
      return Response.json({
        schemaVersion: 1,
        sourceVersion: 'v51',
        character: {
          id: 1,
          name: '林若悠',
          aliases: [],
          enabled: true,
          sourceComment: '详细人物:林若悠',
          affiliation: '玉灵宫',
          gender: '女',
          world: '仙界',
          realm: '玄仙初期',
          realmTier: '玄仙境',
          rawText: '林若悠',
          image: 'lin.png',
          ...overrides,
        },
      });
    }
    return new Response('missing', { status: 404 });
  });

  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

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
