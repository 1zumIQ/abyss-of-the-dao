import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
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
    expect(shareSource).toContain("from './http'");
    expect(ogSource).toContain("from './http'");
    expect(shareSource).not.toContain('function getRequestOrigin');
    expect(ogSource).not.toContain('function getRequestOrigin');
  });

  it('does not fetch or synthesize fonts while rendering OG images', () => {
    const rootDir = resolve(import.meta.dirname, '..');
    const ogSource = readFileSync(resolve(rootDir, 'api/og.tsx'), 'utf8');

    expect(ogSource).not.toContain('loadDynamicFont');
    expect(ogSource).not.toContain('fonts.googleapis.com');
    expect(ogSource).not.toContain('Noto Sans SC');
    expect(ogSource).not.toContain('await fetch');
    expect(ogSource).not.toContain('fonts:');
  });

  it('emits CommonJS-loadable serverless functions for Vercel', () => {
    const rootDir = resolve(import.meta.dirname, '..');
    const outputDir = mkdtempSync(join(tmpdir(), 'daoyuan-api-build-'));
    const apiPackage = JSON.parse(readFileSync(resolve(rootDir, 'api/package.json'), 'utf8')) as {
      type?: string;
    };
    const sharedPackagePath = resolve(rootDir, 'shared/package.json');

    expect(apiPackage.type).toBe('commonjs');
    expect(existsSync(sharedPackagePath)).toBe(true);
    const sharedPackage = JSON.parse(readFileSync(sharedPackagePath, 'utf8')) as {
      type?: string;
    };
    expect(sharedPackage.type).toBe('commonjs');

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

      const compiledShare = readFileSync(join(outputDir, 'api/share.js'), 'utf8');
      const compiledShareStore = readFileSync(join(outputDir, 'api/share-store.js'), 'utf8');
      const compiledOg = readFileSync(join(outputDir, 'api/og.js'), 'utf8');
      const compiledSharedCharacter = readFileSync(join(outputDir, 'shared/character.js'), 'utf8');
      const compiledSharedShare = readFileSync(join(outputDir, 'shared/share.js'), 'utf8');
      const compiledSharedVersion = readFileSync(join(outputDir, 'shared/version.js'), 'utf8');
      expect(compiledOg).not.toContain('require("@vercel/og")');
      expect(compiledOg).not.toContain("require('@vercel/og')");
      expect(compiledShare).not.toContain('require("../src/domain/character")');
      expect(compiledShareStore).not.toContain('require("../src/domain/character")');
      expect(compiledOg).not.toContain('require("../src/domain/character")');
      expect(compiledShareStore).not.toContain('require("../share-common")');
      expect(compiledOg).toContain('require("../shared/character")');
      expect(compiledShare).toContain('require("../shared/version")');
      expect(compiledOg).toContain('require("../shared/version")');
      expect(compiledShareStore).toContain('require("../shared/share")');
      expect(compiledSharedCharacter).toContain('function characterImageFor');
      expect(compiledSharedShare).toContain('DEFAULT_SHARE_MESSAGE');
      expect(compiledSharedVersion).toContain('function normalizeVersionKey');
      expect(compiledOg).toContain('return import(specifier)');
      expect(compiledOg).toContain('require.resolve("@vercel/og")');
      expect(compiledOg).toContain('pathToFileURL');

      copyFileSync(resolve(rootDir, 'package.json'), join(outputDir, 'package.json'));
      copyFileSync(resolve(rootDir, 'api/package.json'), join(outputDir, 'api/package.json'));
      copyFileSync(sharedPackagePath, join(outputDir, 'shared/package.json'));
      symlinkSync(resolve(rootDir, 'node_modules'), join(outputDir, 'node_modules'), 'dir');

      const requireScript = [
        join(outputDir, 'api/share.js'),
        join(outputDir, 'api/og.js'),
      ]
        .map((filePath) => `require(${JSON.stringify(filePath)});`)
        .join('\n');

      const requireArgs = [
        ...(process.allowedNodeEnvironmentFlags.has('--no-require-module') ? ['--no-require-module'] : []),
        '-e',
        requireScript,
      ];

      execFileSync(process.execPath, requireArgs, {
        cwd: outputDir,
        stdio: 'pipe',
      });
    } finally {
      rmSync(outputDir, { recursive: true, force: true });
    }
  });
});
