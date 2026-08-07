import { describe, expect, it, vi } from 'vitest';
import { stripVTControlCharacters } from 'node:util';
import { releaseScriptAssets } from './release-script-assets';
import { WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_ENV } from './workshop-dymod-public-key-registry';

const registryStub = () => ({
  value: '{}',
  source: 'fixture',
});

describe('releaseScriptAssets', () => {
  it('prints a grouped release summary with term widget, applause, and term index links', async () => {
    const calls: string[][] = [];
    const logs: string[] = [];
    const runPnpm = vi.fn(async (args: string[]) => {
      calls.push(args);
      if (args[0] === 'publish:script') {
        expect(logs.join('\n')).not.toContain('Release complete');
      }
      return { stdout: '[data:v52] noisy child output\n' };
    });

    await releaseScriptAssets({
      argv: [
        '--channel',
        'preview',
        '--app-origin',
        'https://daoyuan-git-dev.example.vercel.app',
        '--asset-origin',
        'https://cdn.example.com',
      ],
      runPnpm,
      readWorkshopDymodPublicKeyRegistry: registryStub,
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
        '--canonical-origin',
        'https://preview.daoyuan.mayuworld.com',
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
      ],
    ]);
    const output = stripVTControlCharacters(logs.join('\n'));
    expect(output).toContain('Script asset release');
    expect(output).toContain('preview · 20260707153022-a1b2c3d');
    expect(output).toContain('1/3  Catalog data generated');
    expect(output).toContain('2/3  Script assets bundled');
    expect(output).toContain('3/3  Release published');
    expect(output).toContain('Entrypoints');
    expect(output).toContain('Term widget');
    expect(output).toContain('Applause');
    expect(output).toContain('https://cdn.example.com/scripts/preview/releases/20260707153022-a1b2c3d/daoyuan-term-widget.min.js');
    expect(output).toContain('https://cdn.example.com/scripts/preview/releases/20260707153022-a1b2c3d/daoyuan-applause.min.js');
    expect(output).toContain('https://cdn.example.com/scripts/preview/latest/daoyuan-applause.min.js');
    expect(output).toContain('https://cdn.example.com/scripts/preview/latest/term-index/latest.json');
    expect(output).toContain('Latest purge  completed and verified');
    expect(output).not.toContain('noisy child output');
  });

  it('checks production cleanliness before building and allows its generated data changes to publish', async () => {
    const events: string[] = [];
    const calls: string[][] = [];

    await releaseScriptAssets({
      argv: ['--channel', 'prod', '--asset-origin', 'https://cdn.example.com'],
      getGitStatus: async () => {
        events.push('git-status');
        return '';
      },
      getGitSha: async () => {
        events.push('git-sha');
        return 'a1b2c3d4e5f6';
      },
      runPnpm: async (args) => {
        events.push(args[0]);
        calls.push(args);
      },
      readWorkshopDymodPublicKeyRegistry: registryStub,
      now: () => new Date('2026-07-07T15:30:22.000Z'),
      log: () => undefined,
    });

    expect(events).toEqual([
      'git-status',
      'git-sha',
      'build:data',
      'build:script',
      'publish:script',
    ]);
    expect(calls[2]).toEqual(expect.arrayContaining(['publish:script', '--allow-dirty']));
    expect(calls[1]).toEqual(expect.arrayContaining([
      'build:script',
      '--canonical-origin',
      'https://daoyuan.mayuworld.com',
    ]));
  });

  it('allows preview releases to override the canonical origin explicitly', async () => {
    const calls: string[][] = [];

    await releaseScriptAssets({
      argv: [
        '--channel',
        'preview',
        '--app-origin',
        'https://daoyuan-git-dev.example.vercel.app',
        '--canonical-origin',
        'https://canonical-preview.example.com',
      ],
      runPnpm: async (args) => {
        calls.push(args);
      },
      readWorkshopDymodPublicKeyRegistry: registryStub,
      getGitSha: async () => 'a1b2c3d4e5f6',
      now: () => new Date('2026-07-07T15:30:22.000Z'),
      log: () => undefined,
    });

    expect(calls[1]).toEqual(expect.arrayContaining([
      'build:script',
      '--canonical-origin',
      'https://canonical-preview.example.com',
    ]));
  });

  it('rejects a dirty production worktree before running any build step', async () => {
    const runPnpm = vi.fn(async () => ({}));
    const getGitSha = vi.fn(async () => 'a1b2c3d4e5f6');

    await expect(releaseScriptAssets({
      argv: ['--channel', 'prod'],
      getGitStatus: async () => ' M src/modules/catalog/terms/widget/example.ts',
      getGitSha,
      runPnpm,
    })).rejects.toThrow('Production script release requires a clean Git worktree before building');

    expect(getGitSha).not.toHaveBeenCalled();
    expect(runPnpm).not.toHaveBeenCalled();
  });

  it('keeps the explicit dirty-production override', async () => {
    const getGitStatus = vi.fn(async () => ' M src/modules/catalog/terms/widget/example.ts');
    const calls: string[][] = [];

    await releaseScriptAssets({
      argv: ['--channel', 'prod', '--allow-dirty'],
      getGitStatus,
      getGitSha: async () => 'a1b2c3d4e5f6',
      readWorkshopDymodPublicKeyRegistry: registryStub,
      runPnpm: async (args) => {
        calls.push(args);
      },
      now: () => new Date('2026-07-07T15:30:22.000Z'),
      log: () => undefined,
    });

    expect(getGitStatus).not.toHaveBeenCalled();
    expect(calls[2]).toEqual(expect.arrayContaining(['publish:script', '--allow-dirty']));
  });

  it('fails fast before any build step when no registry source provides a value', async () => {
    const runPnpm = vi.fn(async () => ({}));
    const getGitSha = vi.fn(async () => 'a1b2c3d4e5f6');

    await expect(releaseScriptAssets({
      argv: [
        '--channel',
        'preview',
        '--app-origin',
        'https://daoyuan-git-dev.example.vercel.app',
      ],
      readWorkshopDymodPublicKeyRegistry: () => undefined,
      getGitSha,
      runPnpm,
      log: () => undefined,
    })).rejects.toThrow(
      `${WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_ENV} or add it to apps/scripts/.env.preview.local or apps/workshop/.env.cloudflare.preview`,
    );

    expect(runPnpm).not.toHaveBeenCalled();
  });

  it('injects the resolved registry only into the build step and logs its source', async () => {
    const calls: Array<[string[], Record<string, string> | undefined]> = [];
    const logs: string[] = [];

    await releaseScriptAssets({
      argv: [
        '--channel',
        'preview',
        '--app-origin',
        'https://daoyuan-git-dev.example.vercel.app',
      ],
      readWorkshopDymodPublicKeyRegistry: () => ({
        value: 'trust-root',
        source: 'apps/scripts/.env.preview.local',
      }),
      runPnpm: async (args, env) => {
        calls.push([args, env]);
      },
      getGitSha: async () => 'a1b2c3d4e5f6',
      now: () => new Date('2026-07-07T15:30:22.000Z'),
      log: (message) => logs.push(message),
    });

    expect(calls[0][1]).toBeUndefined();
    expect(calls[1][1]).toEqual({
      [WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_ENV]: 'trust-root',
    });
    expect(calls[2][1]).toBeUndefined();
    expect(logs.join('\n')).toContain('trust root: apps/scripts/.env.preview.local');
  });
});
