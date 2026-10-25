// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordSentryRelease, SENTRY_SOURCE_MAPS_ENV, uploadSentrySourceMaps } from '@daoyuan/cli/sentry';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_ENV } from './build-script-assets';
import {
  WORKSHOP_PUBLIC_SENTRY_DSN_ENV,
  releaseScriptAssets,
  resolveWorkshopDymodPublicKeyRegistry,
  resolveWorkshopPublicSentryDsn,
} from './release-script-assets';

const registryStub = () => ({
  value: '{}',
  source: 'fixture',
});

vi.mock('@daoyuan/cli/sentry', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/cli/sentry')>(),
  uploadSentrySourceMaps: vi.fn(),
  recordSentryRelease: vi.fn(),
}));

beforeEach(() => {
  vi.stubEnv('SENTRY_AUTH_TOKEN', 'sentry-test-token');
  vi.mocked(uploadSentrySourceMaps).mockReset().mockResolvedValue();
  vi.mocked(recordSentryRelease).mockReset().mockResolvedValue();
});

afterEach(() => vi.unstubAllEnvs());

describe('Workshop public Sentry DSN release resolution', () => {
  it('uses the selected channel environment file and rejects invalid or conflicting destinations', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-release-dsn-'));
    const scripts = path.join(directory, 'scripts.env');
    const workshop = path.join(directory, 'workshop.env');
    const dsn = 'https://browser@example.ingest.sentry.io/2';
    vi.stubEnv(WORKSHOP_PUBLIC_SENTRY_DSN_ENV, '');
    try {
      fs.writeFileSync(scripts, 'NEXT_PUBLIC_SENTRY_DSN=\n');
      fs.writeFileSync(workshop, `NEXT_PUBLIC_SENTRY_DSN=${dsn}\n`);
      expect(resolveWorkshopPublicSentryDsn('preview', [scripts, workshop]))
        .toMatchObject({ value: dsn });
      fs.writeFileSync(scripts, 'NEXT_PUBLIC_SENTRY_DSN=https://browser@example.ingest.sentry.io/3\n');
      expect(() => resolveWorkshopPublicSentryDsn('preview', [scripts, workshop]))
        .toThrow('Conflicting NEXT_PUBLIC_SENTRY_DSN');
      fs.writeFileSync(scripts, 'NEXT_PUBLIC_SENTRY_DSN=http://browser@example.ingest.sentry.io/2\n');
      expect(() => resolveWorkshopPublicSentryDsn('preview', [scripts, workshop]))
        .toThrow('Invalid NEXT_PUBLIC_SENTRY_DSN');
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe('Workshop dymod public key registry release resolution', () => {
  it('lets the environment win, then takes the first env file that defines the registry', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-release-registry-'));
    const scripts = path.join(directory, 'scripts.env');
    const workshop = path.join(directory, 'workshop.env');
    vi.stubEnv(WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_ENV, '');
    try {
      fs.writeFileSync(scripts, `${WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_ENV}=from-scripts\n`);
      fs.writeFileSync(workshop, `${WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_ENV}=from-workshop\n`);
      expect(resolveWorkshopDymodPublicKeyRegistry('preview', [scripts, workshop]))
        .toEqual({ value: 'from-scripts', source: expect.stringContaining('scripts.env') });
      vi.stubEnv(WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_ENV, 'from-environment');
      expect(resolveWorkshopDymodPublicKeyRegistry('preview', [scripts, workshop]))
        .toEqual({ value: 'from-environment', source: 'environment' });
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe('releaseScriptAssets', () => {
  it('builds and publishes one release, then prints its identity and asset links', async () => {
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
      readWorkshopPublicSentryDsn: () => undefined,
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
    expect(output).toContain('preview · 20260707153022-a1b2c3d');
    expect(output).toContain('Release complete');
    expect(output).toContain('https://cdn.example.com/scripts/preview/releases/20260707153022-a1b2c3d/daoyuan-term-widget.min.js');
    expect(output).toContain('https://cdn.example.com/scripts/preview/releases/20260707153022-a1b2c3d/daoyuan-applause.min.js');
    expect(output).toContain('https://cdn.example.com/scripts/preview/latest/daoyuan-applause.min.js');
    expect(output).toContain('https://cdn.example.com/scripts/preview/latest/term-index/latest.json');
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
      readWorkshopPublicSentryDsn: () => undefined,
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
      readWorkshopPublicSentryDsn: () => undefined,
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
      readWorkshopPublicSentryDsn: () => undefined,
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

  it('injects the resolved registry and Sentry destination into script bundling', async () => {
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
      readWorkshopPublicSentryDsn: () => ({
        value: 'https://browser@example.ingest.sentry.io/2',
        source: 'apps/workshop/.env.cloudflare.preview',
      }),
      runPnpm: async (args, env) => {
        if (args[0] === 'publish:script') expect(recordSentryRelease).not.toHaveBeenCalled();
        calls.push([args, env]);
      },
      getGitSha: async () => 'a'.repeat(40),
      getGitStatus: async () => '',
      now: () => new Date('2026-07-07T15:30:22.000Z'),
      log: (message) => logs.push(message),
    });

    expect(calls[0][1]).toBeUndefined();
    expect(calls[1][1]).toEqual({
      [WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_ENV]: 'trust-root',
      [WORKSHOP_PUBLIC_SENTRY_DSN_ENV]: 'https://browser@example.ingest.sentry.io/2',
      [SENTRY_SOURCE_MAPS_ENV]: 'true',
    });
    expect(calls[2][1]).toBeUndefined();
    expect(logs.join('\n')).toContain('trust root: apps/scripts/.env.preview.local');
    expect(recordSentryRelease).toHaveBeenCalledWith(
      expect.objectContaining({ project: 'daoyuan-workshop-preview' }),
      '20260707153022-aaaaaaa', 'preview', { commit: 'a'.repeat(40) },
    );
  });

  it('stops before CDN publication when the source-map upload fails', async () => {
    vi.mocked(uploadSentrySourceMaps).mockRejectedValueOnce(new Error('Upload failed'));
    const commands: string[] = [];
    await expect(releaseScriptAssets({
      argv: ['--channel', 'preview', '--app-origin', 'https://preview.example'],
      getGitSha: async () => 'a1b2c3d4',
      getGitStatus: async () => '',
      readWorkshopDymodPublicKeyRegistry: registryStub,
      readWorkshopPublicSentryDsn: () => ({ value: 'https://browser@example.ingest.sentry.io/2', source: 'fixture' }),
      runPnpm: async args => { commands.push(args[0]!); },
      log: () => undefined,
    })).rejects.toMatchObject({
      message: expect.stringMatching(
        /failed at sentry:source-maps\. Completed: build:data, build:script\. Sentry may hold some source maps/u,
      ),
      cause: new Error('Upload failed'),
    });
    expect(commands).toEqual(['build:data', 'build:script']);
  });

  it.each(['dirty', 'publish-failure', 'tracking-failure'] as const)(
    'registers the exact Scripts release only after successful CDN publication: %s', async (outcome) => {
      const events: string[] = [];
      const commit = 'a'.repeat(40);
      vi.mocked(recordSentryRelease).mockImplementationOnce(async () => {
        events.push('sentry:release');
        if (outcome === 'tracking-failure') throw new Error('Sentry unavailable');
      });
      const release = releaseScriptAssets({
        argv: ['--channel', 'preview', '--app-origin', 'https://preview.example'],
        getGitSha: async () => commit,
        getGitStatus: async () => outcome === 'dirty' ? ' M src/entry.ts' : '',
        readWorkshopDymodPublicKeyRegistry: registryStub,
        readWorkshopPublicSentryDsn: () => ({ value: 'https://browser@example.ingest.sentry.io/2', source: 'fixture' }),
        runPnpm: async (args) => {
          events.push(args[0]!);
          if (args[0] === 'publish:script' && outcome === 'publish-failure') throw new Error('CDN unavailable');
        },
        now: () => new Date('2026-10-25T10:00:00Z'),
        log: () => undefined,
      });
      if (outcome === 'tracking-failure') {
        await expect(release).rejects.toThrow('The CDN release was published and verified');
      } else if (outcome === 'publish-failure') {
        await expect(release).rejects.toThrow('failed at publish:script');
      } else await release;
      expect(events).toEqual(['build:data', 'build:script', 'publish:script',
        ...(outcome === 'publish-failure' ? [] : ['sentry:release'])]);
      if (outcome === 'publish-failure') expect(recordSentryRelease).not.toHaveBeenCalled();
      else expect(recordSentryRelease).toHaveBeenCalledWith(
        expect.objectContaining({ project: 'daoyuan-workshop-preview' }),
        '20261025100000-aaaaaaa', 'preview', { commit: outcome === 'dirty' ? null : commit },
      );
    },
  );

  it('requires upload credentials before starting a Sentry-enabled release', async () => {
    vi.stubEnv('SENTRY_AUTH_TOKEN', '');
    const runPnpm = vi.fn();
    await expect(releaseScriptAssets({
      argv: ['--channel', 'preview', '--app-origin', 'https://preview.example'],
      getGitSha: async () => 'a1b2c3d4',
      readWorkshopDymodPublicKeyRegistry: registryStub,
      readWorkshopPublicSentryDsn: () => ({ value: 'https://browser@example.ingest.sentry.io/2', source: 'fixture' }),
      runPnpm,
      log: () => undefined,
    })).rejects.toThrow('SENTRY_AUTH_TOKEN is required');
    expect(runPnpm).not.toHaveBeenCalled();
  });
});
