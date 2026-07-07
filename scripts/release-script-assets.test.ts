import { jest } from '@jest/globals';
import { releaseScriptAssets } from './release-script-assets';

describe('releaseScriptAssets', () => {
  it('prints the release version and full current and latest links after publishing completes', async () => {
    const calls: string[][] = [];
    const logs: string[] = [];
    const runPnpm = jest.fn(async (args: string[]) => {
      calls.push(args);
      if (args[0] === 'publish:script') {
        expect(logs).toEqual([]);
      }
      return {};
    });

    await releaseScriptAssets({
      argv: [
        '--channel',
        'preview',
        '--app-origin',
        'https://daoyuan-git-dev.example.vercel.app',
        '--asset-origin',
        'https://cdn.example.com',
        '--no-purge',
      ],
      runPnpm,
      getGitSha: async () => 'a1b2c3d4e5f6',
      now: () => new Date('2026-07-07T15:30:22.000Z'),
      log: (message) => logs.push(message),
    });

    expect(calls).toEqual([
      ['build:data'],
      [
        'build:script',
        '--channel',
        'preview',
        '--asset-origin',
        'https://cdn.example.com',
        '--app-origin',
        'https://daoyuan-git-dev.example.vercel.app',
        '--release-id',
        '20260707153022-a1b2c3d',
        '--git-sha',
        'a1b2c3d4e5f6',
      ],
      [
        'publish:script',
        '--channel',
        'preview',
        '--asset-origin',
        'https://cdn.example.com',
        '--app-origin',
        'https://daoyuan-git-dev.example.vercel.app',
        '--release-id',
        '20260707153022-a1b2c3d',
        '--git-sha',
        'a1b2c3d4e5f6',
        '--no-purge',
      ],
    ]);
    expect(logs).toEqual([
      '[release:script] completed',
      '[release:script] channel: preview',
      '[release:script] version: 20260707153022-a1b2c3d',
      '[release:script] app origin: https://daoyuan-git-dev.example.vercel.app',
      '[release:script] asset origin: https://cdn.example.com',
      '[release:script] current import: https://cdn.example.com/scripts/preview/releases/20260707153022-a1b2c3d/daoyuan-term-widget.min.js',
      '[release:script] current term index: https://cdn.example.com/scripts/preview/releases/20260707153022-a1b2c3d/term-index/latest.json',
      '[release:script] latest import: https://cdn.example.com/scripts/preview/latest/daoyuan-term-widget.min.js',
      '[release:script] latest term index: https://cdn.example.com/scripts/preview/latest/term-index/latest.json',
      '[release:script] purge: skipped',
    ]);
  });
});
