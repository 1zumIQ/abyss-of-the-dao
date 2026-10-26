import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as getDirectCharacter } from './[version]/characters/[name]/route';
import { GET as getDirectLore } from './[version]/lore/[category]/[entry]/route';
import { GET as getNegotiatedCharacter } from './negotiated/[version]/characters/[name]/route';
import { GET as getNegotiatedLore } from './negotiated/[version]/lore/[category]/[entry]/route';
import {
  generateCharacterMarkdownStaticParams,
  generateLoreMarkdownStaticParams,
} from '@/app/composition/publishing-server-composition';

const redirectMock = vi.hoisted(() => vi.fn((path: string) => {
  throw new Error(`NEXT_REDIRECT:${path}`);
}));

const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
}));

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  redirect: (path: string) => redirectMock(path),
  notFound: () => notFoundMock(),
}); });

describe('agent Markdown route handlers', () => {
  beforeEach(() => {
    redirectMock.mockClear();
    notFoundMock.mockClear();
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://dao.example.com');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('serves direct character Markdown with canonical Link headers', async () => {
    const response = await getDirectCharacter(new Request('https://dao.example.com/md/v52/characters/%E6%9E%97%E8%8B%A5%E6%82%A0'), {
      params: Promise.resolve({ version: 'v52', name: '林若悠' }),
    });
    const body = await response.text();

    expect(response.headers.get('content-type')).toContain('text/markdown; charset=utf-8');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('link')).toBe('<https://dao.example.com/v52/characters/%E6%9E%97%E8%8B%A5%E6%82%A0>; rel="canonical"');
    expect(response.headers.get('vary')).toBeNull();
    expect(body).toContain('type: "character"');
    expect(body).toContain('# 林若悠');
  });

  it('redirects direct and negotiated character aliases to the correct canonical surface', async () => {
    await expect(getDirectCharacter(new Request('https://dao.example.com'), {
      params: Promise.resolve({ version: 'v52', name: '玉灵宫圣女' }),
    })).rejects.toThrow('NEXT_REDIRECT:/md/v52/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');

    await expect(getNegotiatedCharacter(new Request('https://dao.example.com'), {
      params: Promise.resolve({ version: 'v52', name: '玉灵宫圣女' }),
    })).rejects.toThrow('NEXT_REDIRECT:/v52/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
  });

  it('serves negotiated Markdown while the public route owns Vary: Accept', async () => {
    const response = await getNegotiatedLore(new Request('https://dao.example.com/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C'), {
      params: Promise.resolve({ version: 'v52', category: '境界体系', entry: '10-境界' }),
    });
    const body = await response.text();

    expect(response.headers.get('content-type')).toContain('text/markdown; charset=utf-8');
    expect(response.headers.get('vary')).toBeNull();
    expect(response.headers.get('link')).toBe('<https://dao.example.com/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C>; rel="canonical"');
    expect(body).toContain('type: "lore"');
    expect(body).toContain('# 境界');
  });

  it('returns not found and skips static params when agent-friendly output is disabled', async () => {
    vi.stubEnv('DAOYUAN_ENABLE_AGENT_FRIENDLY', 'false');

    await expect(generateCharacterMarkdownStaticParams()).resolves.toEqual([]);
    await expect(generateLoreMarkdownStaticParams()).resolves.toEqual([]);
    await expect(getDirectCharacter(new Request('https://dao.example.com'), {
      params: Promise.resolve({ version: 'v52', name: '林若悠' }),
    })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFoundMock).toHaveBeenCalledTimes(1);
  });

  it('returns not found for invalid or non-canonical lore routes', async () => {
    await expect(getDirectLore(new Request('https://dao.example.com'), {
      params: Promise.resolve({ version: 'latest', category: '境界体系', entry: '10-境界' }),
    })).rejects.toThrow('NEXT_NOT_FOUND');

    await expect(getDirectLore(new Request('https://dao.example.com'), {
      params: Promise.resolve({ version: 'v52', category: '势力', entry: '10-境界' }),
    })).rejects.toThrow('NEXT_NOT_FOUND');
  });
});
