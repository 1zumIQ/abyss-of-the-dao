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
});
