// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  getScriptOutputPaths,
  type BuildScriptAssetsOptions,
} from './build-script-assets';
import {
  buildZoneAssets,
  trustedScriptChannelForDeployment,
} from './build-zone-assets';

describe('buildZoneAssets', () => {
  it('validates both channels with only local Preview trust when the zone is disabled', async () => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-scripts-materialized-'));
    const outputRoots = new Set<string>();
    const buildAssets = vi.fn(async (options: BuildScriptAssetsOptions) => {
      const outputRoot = options.outputRoot;
      if (!outputRoot) throw new Error('disabled validation requires an isolated output root');
      outputRoots.add(outputRoot);
      const marker = path.join(outputRoot, 'public', 'scripts', options.channel ?? 'prod', 'latest', 'marker');
      fs.mkdirSync(path.dirname(marker), { recursive: true });
      fs.writeFileSync(marker, 'validated');
    });

    try {
      await buildZoneAssets({
        enabled: false,
        buildAssets,
        deploymentEnvironment: 'development',
        log: vi.fn(),
        outputRoot,
      });

      expect(buildAssets).toHaveBeenCalledTimes(2);
      expect(buildAssets.mock.calls.map(([options]) => ({
        channel: options.channel,
        registry: options.dymodPublicKeyRegistry,
      }))).toEqual([
        { channel: 'prod', registry: null },
        { channel: 'preview', registry: undefined },
      ]);
      expect(outputRoots.size).toBe(1);
      const [validationRoot] = outputRoots;
      expect(fs.existsSync(validationRoot)).toBe(false);
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }
  });

  it.each([
    ['production', 'prod'],
    ['preview', 'preview'],
  ] as const)(
    'materializes both channels with trust enabled only for the %s deployment',
    async (deploymentEnvironment, trustedChannel) => {
      const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-scripts-materialized-'));
      const buildAssets = vi.fn(async (options: BuildScriptAssetsOptions) => {
        const selectedRoot = options.outputRoot;
        if (!selectedRoot) throw new Error('enabled test requires an explicit output root');
        const marker = path.join(
          getScriptOutputPaths(selectedRoot, options.channel).channelRoot,
          'marker',
        );
        fs.mkdirSync(path.dirname(marker), { recursive: true });
        fs.writeFileSync(marker, 'built');
      });

      try {
        await buildZoneAssets({
          enabled: true,
          buildAssets,
          deploymentEnvironment,
          log: vi.fn(),
          outputRoot,
        });

        expect(buildAssets).toHaveBeenCalledTimes(2);
        expect(buildAssets.mock.calls.map(([options]) => ({
          channel: options.channel,
          registry: options.dymodPublicKeyRegistry,
        }))).toEqual([
          {
            channel: 'prod',
            registry: trustedChannel === 'prod' ? undefined : null,
          },
          {
            channel: 'preview',
            registry: trustedChannel === 'preview' ? undefined : null,
          },
        ]);
        for (const channel of ['prod', 'preview'] as const) {
          expect(fs.readFileSync(
            path.join(getScriptOutputPaths(outputRoot, channel).channelRoot, 'marker'),
            'utf8',
          )).toBe('built');
        }
      } finally {
        fs.rmSync(outputRoot, { recursive: true, force: true });
      }
    },
  );

  it('removes stale materialized channel assets while preserving shared fixtures when disabled', async () => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-scripts-materialized-'));
    const fixture = path.join(outputRoot, 'public', 'scripts', 'fixture.html');
    fs.mkdirSync(path.dirname(fixture), { recursive: true });
    fs.writeFileSync(fixture, 'fixture');

    for (const channel of ['prod', 'preview'] as const) {
      const marker = path.join(getScriptOutputPaths(outputRoot, channel).channelRoot, 'marker');
      fs.mkdirSync(path.dirname(marker), { recursive: true });
      fs.writeFileSync(marker, 'stale');
    }

    try {
      await buildZoneAssets({
        enabled: false,
        outputRoot,
        buildAssets: vi.fn(async () => undefined),
        deploymentEnvironment: 'preview',
        log: vi.fn(),
      });

      expect(fs.existsSync(getScriptOutputPaths(outputRoot, 'prod').channelRoot)).toBe(false);
      expect(fs.existsSync(getScriptOutputPaths(outputRoot, 'preview').channelRoot)).toBe(false);
      expect(fs.readFileSync(fixture, 'utf8')).toBe('fixture');
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }
  });

  it('removes the disposable validation root when artifact compilation fails', async () => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-scripts-materialized-'));
    let validationRoot: string | undefined;
    const buildAssets = vi.fn(async (options: BuildScriptAssetsOptions) => {
      validationRoot = options.outputRoot;
      throw new Error('invalid widget artifact');
    });

    try {
      await expect(buildZoneAssets({
        enabled: false,
        buildAssets,
        deploymentEnvironment: 'development',
        log: vi.fn(),
        outputRoot,
      })).rejects.toThrow('invalid widget artifact');

      expect(validationRoot).toBeDefined();
      expect(fs.existsSync(validationRoot!)).toBe(false);
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }
  });

  it('rejects unknown deployment environments instead of guessing a trust domain', () => {
    expect(() => trustedScriptChannelForDeployment('staging')).toThrow(
      'Unsupported VERCEL_ENV for Scripts zone build: staging',
    );
  });
});
