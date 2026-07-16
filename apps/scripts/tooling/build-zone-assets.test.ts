import { jest } from '@jest/globals';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  getScriptOutputPaths,
  type BuildScriptAssetsOptions,
} from './build-script-assets';
import { buildZoneAssets } from './build-zone-assets';

describe('buildZoneAssets', () => {
  it('fully builds both channels in a disposable output root when the zone is disabled', async () => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-scripts-materialized-'));
    const outputRoots = new Set<string>();
    const buildAssets = jest.fn(async (options: BuildScriptAssetsOptions) => {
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
        log: jest.fn(),
        outputRoot,
      });

      expect(buildAssets).toHaveBeenCalledTimes(2);
      expect(buildAssets.mock.calls.map(([options]) => options.channel)).toEqual(['prod', 'preview']);
      expect(outputRoots.size).toBe(1);
      const [validationRoot] = outputRoots;
      expect(fs.existsSync(validationRoot)).toBe(false);
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }
  });

  it('materializes both channels through the default output root only when enabled', async () => {
    const buildAssets = jest.fn(async (_options: BuildScriptAssetsOptions) => undefined);

    await buildZoneAssets({
      enabled: true,
      buildAssets,
      log: jest.fn(),
    });

    expect(buildAssets).toHaveBeenCalledTimes(2);
    expect(buildAssets.mock.calls.map(([options]) => options.channel)).toEqual(['prod', 'preview']);
    expect(buildAssets.mock.calls.every(([options]) => options.outputRoot === undefined)).toBe(true);
  });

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
        buildAssets: jest.fn(async () => undefined),
        log: jest.fn(),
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
    const buildAssets = jest.fn(async (options: BuildScriptAssetsOptions) => {
      validationRoot = options.outputRoot;
      throw new Error('invalid widget artifact');
    });

    try {
      await expect(buildZoneAssets({
        enabled: false,
        buildAssets,
        log: jest.fn(),
        outputRoot,
      })).rejects.toThrow('invalid widget artifact');

      expect(validationRoot).toBeDefined();
      expect(fs.existsSync(validationRoot!)).toBe(false);
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }
  });
});
