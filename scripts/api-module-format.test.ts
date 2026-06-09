import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

describe('Vercel API module format', () => {
  it('emits ESM-compatible serverless functions', () => {
    const rootDir = resolve(import.meta.dirname, '..');
    const outputDir = mkdtempSync(join(tmpdir(), 'daoyuan-api-build-'));

    try {
      execFileSync(
        process.execPath,
        [
          resolve(rootDir, 'node_modules/typescript/bin/tsc'),
          '-p',
          resolve(rootDir, 'api/tsconfig.json'),
          '--outDir',
          outputDir,
          '--declaration',
          'false',
          '--sourceMap',
          'false',
        ],
        { cwd: rootDir, stdio: 'pipe' }
      );

      writeFileSync(join(outputDir, 'package.json'), '{"type":"module"}\n');
      symlinkSync(resolve(rootDir, 'node_modules'), join(outputDir, 'node_modules'), 'dir');

      const importScript = [
        join(outputDir, 'api/share.js'),
        join(outputDir, 'api/og.js'),
      ]
        .map((filePath) => `await import(${JSON.stringify(pathToFileURL(filePath).href)});`)
        .join('\n');

      execFileSync(process.execPath, ['--input-type=module', '-e', importScript], {
        cwd: outputDir,
        stdio: 'pipe',
      });
    } finally {
      rmSync(outputDir, { recursive: true, force: true });
    }
  });
});
