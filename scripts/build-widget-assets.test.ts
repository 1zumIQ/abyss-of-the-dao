import { jest } from '@jest/globals';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildWidgetAssets, getWidgetOutputPaths } from './build-widget-assets';

describe('buildWidgetAssets', () => {
  it('writes versioned term indexes and latest.json from generated datasets', async () => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-widget-'));

    try {
      await buildWidgetAssets({
        outputRoot,
        canonicalOrigin: 'https://daoyuan.mayuworld.com',
        bundleWidget: false,
      });

      const paths = getWidgetOutputPaths(outputRoot);
      for (const version of ['v49', 'v50', 'v51', 'v52']) {
        expect(fs.existsSync(path.join(paths.termIndexDir, `${version}.json`))).toBe(true);
      }

      const latest = JSON.parse(fs.readFileSync(path.join(paths.termIndexDir, 'latest.json'), 'utf8')) as {
        sourceVersion?: string;
        records?: unknown[];
      };
      expect(latest.sourceVersion).toBe('v52');
      expect(latest.records?.length).toBeGreaterThan(0);
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }
  });

  it('writes the public loader and internal runtime bundles', async () => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-widget-'));
    const build = jest.fn(async (options: { outfile: string }) => {
      const contents = options.outfile.endsWith('daoyuan-term-widget.runtime.js')
        ? 'runtime bundle with autoInstall'
        : 'loader bundle with daoyuan-term-widget.runtime.js';
      fs.mkdirSync(path.dirname(options.outfile), { recursive: true });
      fs.writeFileSync(options.outfile, contents);
    });
    try {
      await buildWidgetAssets({
        outputRoot,
        canonicalOrigin: 'https://daoyuan.mayuworld.com',
        bundleBuilder: build,
      });

      const paths = getWidgetOutputPaths(outputRoot);
      expect(fs.existsSync(paths.widgetBundle)).toBe(true);
      expect(fs.existsSync(paths.widgetRuntimeBundle)).toBe(true);
      expect(fs.readFileSync(paths.widgetBundle, 'utf8')).toContain('daoyuan-term-widget.runtime.js');
      expect(fs.readFileSync(paths.widgetRuntimeBundle, 'utf8')).toContain('autoInstall');
      expect(build).toHaveBeenCalledTimes(2);
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }
  });
});
