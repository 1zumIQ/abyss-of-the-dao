import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

describe('Vercel API module format', () => {
  it('uses Web Handlers instead of the legacy req/res API', () => {
    const rootDir = resolve(import.meta.dirname, '..');
    const shareSource = readFileSync(resolve(rootDir, 'api/share.ts'), 'utf8');
    const ogSource = readFileSync(resolve(rootDir, 'api/og.tsx'), 'utf8');

    expect(shareSource).toContain('export function GET(request: Request)');
    expect(ogSource).toContain('export async function GET(request: Request)');
    expect(shareSource).not.toContain('@vercel/node');
    expect(ogSource).not.toContain('@vercel/node');
    expect(shareSource).not.toContain('req.query');
    expect(shareSource).not.toContain('res.redirect');
  });

  it('emits CommonJS-loadable serverless functions for Vercel', () => {
    const rootDir = resolve(import.meta.dirname, '..');
    const outputDir = mkdtempSync(join(tmpdir(), 'daoyuan-api-build-'));
    const apiPackage = JSON.parse(readFileSync(resolve(rootDir, 'api/package.json'), 'utf8')) as {
      type?: string;
    };

    expect(apiPackage.type).toBe('commonjs');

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

      copyFileSync(resolve(rootDir, 'api/package.json'), join(outputDir, 'api/package.json'));
      symlinkSync(resolve(rootDir, 'node_modules'), join(outputDir, 'node_modules'), 'dir');

      const requireScript = [
        join(outputDir, 'api/share.js'),
        join(outputDir, 'api/og.js'),
      ]
        .map((filePath) => `require(${JSON.stringify(filePath)});`)
        .join('\n');

      execFileSync(process.execPath, ['-e', requireScript], {
        cwd: outputDir,
        stdio: 'pipe',
      });
    } finally {
      rmSync(outputDir, { recursive: true, force: true });
    }
  });
});
