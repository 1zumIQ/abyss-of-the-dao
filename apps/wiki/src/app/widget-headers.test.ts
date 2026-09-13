import { describe, expect, it, vi } from 'vitest';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

describe('script public headers', () => {
  it('keeps the dedicated applause page embeddable while retaining nosniff', async () => {
    vi.stubEnv('DAOYUAN_WIKI_PLATFORM_PROVIDER', 'cloudflare');
    const configModule = await import(
      pathToFileURL(resolve(process.cwd(), 'next.config.mjs')).href
    ) as {
      default: {
        headers(): Promise<readonly {
          source: string;
          headers: readonly { key: string; value: string }[];
        }[]>;
      };
    };

    const rules = await configModule.default.headers();
    const applause = rules.find(({ source }) => source === '/embed/applause');

    expect(Object.fromEntries(
      applause?.headers.map(({ key, value }) => [key, value]) ?? [],
    )).toEqual({
      'Content-Security-Policy': 'frame-ancestors * tauri://localhost',
      'X-Content-Type-Options': 'nosniff',
    });
  });
});
