import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from '@jest/globals';

const root = resolve(import.meta.dirname, '../../..');

function gitFiles(paths: string[]): string[] {
  const output = execFileSync('git', [
    '-C',
    root,
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    '--',
    ...paths,
  ], {
    encoding: 'utf8',
  });
  return output
    .split('\n')
    .filter(Boolean)
    .filter((file) => existsSync(join(root, file)));
}

const ogRuntimeFiles = [
  'apps/wiki/src/app/api/og/route.tsx',
  'packages/catalog-data/src/server/index.ts',
  'apps/wiki/src/modules/catalog/sharing/server/share-repository.ts',
  'apps/wiki/src/platform/http/server/index.ts',
  'apps/wiki/src/modules/catalog/publishing/server/og-render.tsx',
  'apps/wiki/src/modules/catalog/publishing/server/og-assets.ts',
];


const serverOnlyFiles = [
  'apps/wiki/src/modules/catalog/character-detail/server/character-detail-projection.ts',
  'apps/wiki/src/modules/catalog/modal/server/character-projection.ts',
  'apps/wiki/src/modules/catalog/modal/server/lore-projection.ts',
  'apps/wiki/src/modules/catalog/gallery/server/gallery-data.ts',
  'apps/wiki/src/app/[version]/(gallery)/page.tsx',
  'apps/wiki/src/app/[version]/characters/[name]/page.tsx',
];
const serverOnlyGuardFiles = [
  'apps/wiki/src/modules/catalog/character-detail/server/index.ts',
  'apps/wiki/src/modules/catalog/character-detail/server/character-detail-projection.ts',
  'apps/wiki/src/modules/catalog/modal/server/index.ts',
  'apps/wiki/src/modules/catalog/modal/server/character-projection.ts',
  'apps/wiki/src/modules/catalog/modal/server/lore-projection.ts',
  'apps/wiki/src/modules/catalog/gallery/server/index.ts',
  'apps/wiki/src/modules/catalog/gallery/server/gallery-data.ts',
  'apps/wiki/src/app/composition/VersionGallery.tsx',
  'apps/wiki/src/modules/catalog/sharing/server/share-landing.ts',
  'apps/wiki/src/modules/catalog/sharing/server/share-resolution.ts',
];
const runtimeSourceFiles = gitFiles(['apps/wiki/src', 'packages/catalog-data/src/server']).filter((file) => {
  if (file.endsWith('.test.ts') || file.endsWith('.test.tsx')) return false;
  return /\.(ts|tsx)$/.test(file);
});
const runtimeLocationReplaceAllowlist = new Set([
  // OAuth current-tab mode returns to a strictly normalized same-origin path.
  // This is not the retired raw HTML share-landing redirect.
  'apps/wiki/src/modules/auth/discord-oauth/server/callback-response.ts',
]);
const legacyClientModalPatterns = [
  new RegExp(`\\bmodal${'CharacterData'}\\b`),
  new RegExp(`\\bload${'Modal'}CharacterByName\\b`),
  new RegExp(`\\b${'Modal'}VersionState\\b`),
  new RegExp(`\\b${'Character'}Modal\\b`),
];

describe('runtime boundary architecture safety', () => {
  it('keeps OG route sources free of CommonJS and legacy public data paths', () => {
    for (const file of ogRuntimeFiles) {
      const source = readFileSync(join(root, file), 'utf8');
      expect(source).not.toMatch(/require\s*\(/);
      expect(source).not.toContain('new Function');
      expect(source).not.toContain('@vercel/og');
      expect(source).not.toMatch(/public\/data/);
    }
  });

  it('declares Node runtime for the OG route handler', () => {
    const source = readFileSync(join(root, 'apps/wiki/src/app/api/og/route.tsx'), 'utf8');
    expect(source).toContain("export const runtime = 'nodejs'");
    expect(source).not.toContain("export const runtime = 'edge'");
  });


  it('keeps server component data paths from self-fetching public JSON', () => {
    for (const file of serverOnlyFiles) {
      const source = readFileSync(join(root, file), 'utf8');
      expect(source).not.toMatch(/fetch\s*\(/);
      expect(source).not.toMatch(/public\/data/);
      expect(source).not.toMatch(/data\/v(?:49|50|51)\.json/);
    }
  });

  it('marks server-only helper modules with the server-only guard', () => {
    for (const file of serverOnlyGuardFiles) {
      const source = readFileSync(join(root, file), 'utf8');
      expect(source).toContain("import 'server-only';");
    }
  });

  it('does not add app dataset API routes for client data loading', () => {
    const appFiles = readFileSync(join(root, 'apps/wiki/src/app/page.tsx'), 'utf8');
    expect(appFiles).not.toContain('/api/datasets');
    expect(readFileSync(join(root, 'apps/wiki/src/app/[version]/(gallery)/page.tsx'), 'utf8')).not.toContain(
      '/api/datasets',
    );
    expect(readFileSync(join(root, 'apps/wiki/src/modules/catalog/gallery/client/GalleryClient.tsx'), 'utf8')).not.toContain(
      '/api/datasets',
    );
  });

  it('keeps runtime source files away from legacy client modal data paths', () => {
    for (const file of runtimeSourceFiles) {
      const source = readFileSync(join(root, file), 'utf8');
      const searchable = `${file}\n${source}`;
      for (const pattern of legacyClientModalPatterns) {
        expect(searchable).not.toMatch(pattern);
      }
    }
  });

  it('does not reintroduce raw HTML share redirects or client share landing controllers', () => {
    for (const file of runtimeSourceFiles) {
      const source = readFileSync(join(root, file), 'utf8');
      if (!runtimeLocationReplaceAllowlist.has(file)) {
        expect(source).not.toContain('window.location.replace');
      }
      expect(source).not.toContain('ShareLandingController');
      expect(source).not.toContain('shareLandingRoute');
      expect(source).not.toContain('createShareHandlers');
    }
  });
});
