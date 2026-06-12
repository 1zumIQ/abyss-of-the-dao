import { stubEnv, stubGlobal, unstubAllEnvs, unstubAllGlobals } from '#test/helpers';
import { __ogLayoutForTest } from '../src/server/og-render';

type TestFragmentLine = Parameters<typeof __ogLayoutForTest.getFragmentLineLayout>[0];

function contextTextLine(text: string, role: 'before' | 'after' = 'after'): TestFragmentLine {
  return { kind: 'text', text, role };
}

function selectedTextLine(text: string): TestFragmentLine {
  return { kind: 'text', text, role: 'selected' };
}

describe('OG fragment context layout', () => {
  const longContextText = '混元道体天生近道灵台澄澈万法不侵'.repeat(5);
  const longSelectedText = '身份：商家遗女凡人商队主气运深厚亲和力卓绝'.repeat(3);
  const sharedMessage = '测试一个比较长的选区分享 OG，'.repeat(8);

  it('uses the available right-side width before wrapping context text', () => {
    const line = contextTextLine('青莲剑气绕身三寸不散凝成细密护体灵纹映照眉心紫府');
    const layout = __ogLayoutForTest.getFragmentLineLayout(line, 'context', 0, 3);

    expect(layout.visualLines).toHaveLength(1);
    expect(layout.visualLines[0]?.widthPx).toBeGreaterThanOrEqual(640);
  });

  it('spends the before/after budget by visual lines instead of source lines', () => {
    const longLine = contextTextLine(longContextText);
    const fitted = __ogLayoutForTest.fitContextLines(
      [
        longLine,
        contextTextLine('这是一条后续短句'),
        contextTextLine('这是第三条后续短句'),
      ],
      'after',
      3
    );
    const layout = __ogLayoutForTest.getFragmentLineLayout(longLine, 'context', 0, 3);

    expect(layout.visualLines).toHaveLength(3);
    expect(fitted).toEqual([longLine]);
  });

  it('keeps a later long context line capped to the remaining visual budget', () => {
    const shortLine = contextTextLine('她在殿外停步。');
    const longLine = contextTextLine(longContextText);
    const fitted = __ogLayoutForTest.fitContextLines([shortLine, longLine], 'after', 3);
    const visualLineCount = fitted.reduce((sum, line, index) => {
      return sum + __ogLayoutForTest.getFragmentLineLayout(line, 'context', index, line.visualLineLimit ?? 3).visualLines.length;
    }, 0);

    expect(fitted).toEqual([shortLine, { ...longLine, visualLineLimit: 2 }]);
    expect(visualLineCount).toBeLessThanOrEqual(3);
  });

  it('caps selected text to complete visual rows inside the blue box content budget', () => {
    const lines = [
      selectedTextLine(longSelectedText),
      selectedTextLine(longSelectedText.replace('身份', '外貌')),
      selectedTextLine(longSelectedText.replace('身份', '技艺')),
    ];
    const layout = __ogLayoutForTest.getSelectedFragmentLayout(lines, 239);

    expect(layout.contentBudgetHeight).toBe(211);
    expect(layout.lines).toEqual(lines.slice(0, 2));
    expect(layout.contentHeight).toBeLessThanOrEqual(layout.contentBudgetHeight);
  });

  it('keeps the fragment share message ellipsis inside the third visual row', () => {
    const getMessageLayout = (__ogLayoutForTest as any).getMessageLayout;

    expect(getMessageLayout).toEqual(expect.any(Function));

    const layout = getMessageLayout(sharedMessage);
    const lastLine = layout.visualLines.at(-1);
    const renderedText = layout.visualLines
      .flatMap((line: any) => line.segments.map((segment: any) => segment.text))
      .join('');

    expect(layout.visualLines).toHaveLength(3);
    expect(renderedText).toMatch(/\.\.\.$/);
    expect(lastLine?.contentWidthPx).toBeLessThanOrEqual(lastLine?.widthPx);
  });

  it('renders an expired share fallback image when the short link payload is missing', async () => {
    const rendered: unknown[] = [];
    class FakeImageResponse extends Response {
      constructor(element: unknown) {
        rendered.push(element);
        super('image');
      }
    }

    const handler = __ogLayoutForTest.createOgHandler({
      store: {
        async get() {
          return null;
        },
      },
      ImageResponse: FakeImageResponse as any,
      wikiAvatarUrl: 'data:image/png;base64,test',
    });

    const response = await handler.GET(new Request('https://example.test/api/og?share=expired1'));
    const renderedText = collectText(rendered[0]);
    const imageSources = collectImageSources(rendered[0]);

    expect(response.status).toBe(200);
    expect(renderedText).toContain('分享已过期');
    expect(renderedText).toContain('进入《道渊》人物小全首页');
    expect(imageSources).toContainEqual(expect.stringMatching(/^data:image\/png;base64,/));
    expect(imageSources).not.toContain('https://example.test/icon-192.png');
  });

  it('rejects direct latest OG requests', async () => {
    const rendered: unknown[] = [];
    class FakeImageResponse extends Response {
      constructor(element: unknown) {
        rendered.push(element);
        super('image');
      }
    }

    const handler = __ogLayoutForTest.createOgHandler({
      store: {
        async get() {
          return null;
        },
      },
      ImageResponse: FakeImageResponse as any,
      wikiAvatarUrl: 'data:image/png;base64,test',
    });

    const response = await handler.GET(new Request('https://example.test/api/og?name=林若悠&version=latest'));

    expect(response.status).toBe(400);
    expect(await response.text()).toBe('Invalid version');
    expect(rendered).toHaveLength(0);
  });

  it('treats invalid direct OG version parameters as bad requests', async () => {
    const rendered: unknown[] = [];
    class FakeImageResponse extends Response {
      constructor(element: unknown) {
        rendered.push(element);
        super('image');
      }
    }

    const handler = __ogLayoutForTest.createOgHandler({
      store: {
        async get() {
          return null;
        },
      },
      ImageResponse: FakeImageResponse as any,
      wikiAvatarUrl: 'data:image/png;base64,test',
    });

    const response = await handler.GET(new Request('https://example.test/api/og?name=林若悠&version=bad'));

    expect(response.status).toBe(400);
    expect(rendered).toHaveLength(0);
  });

  it('uses the legacy concrete version when a stored share payload has no version', async () => {
    const rendered: unknown[] = [];
    stubEdgeCharacterFetch();
    class FakeImageResponse extends Response {
      constructor(element: unknown) {
        rendered.push(element);
        super('image');
      }
    }

    const handler = __ogLayoutForTest.createOgHandler({
      store: {
        async get() {
          return {
            schemaVersion: 1,
            name: '林若悠',
            createdAt: '2026-06-10T00:00:00.000Z',
          };
        },
      },
      ImageResponse: FakeImageResponse as any,
      wikiAvatarUrl: 'data:image/png;base64,test',
    });

    const response = await handler.GET(new Request('https://example.test/api/og?share=legacy123'));
    const renderedText = collectText(rendered[0]);

    expect(response.status).toBe(200);
    expect(renderedText).toContain('林若悠');
  });
});

function collectText(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (!value || typeof value !== 'object') return '';
  if (Array.isArray(value)) return value.map(collectText).join('');

  const node = value as { props?: { children?: unknown } };
  return collectText(node.props?.children);
}

function collectImageSources(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  if (Array.isArray(value)) return value.flatMap(collectImageSources);

  const node = value as { type?: unknown; props?: { src?: unknown; children?: unknown } };
  const ownSources = node.type === 'img' && typeof node.props?.src === 'string'
    ? [node.props.src]
    : [];

  return ownSources.concat(collectImageSources(node.props?.children));
}

function stubEdgeCharacterFetch() {
  stubGlobal('fetch', jest.fn(async (input: string | URL) => {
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
        },
      });
    }
    return new Response('missing', { status: 404 });
  }));
}
