import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from '@jest/globals';

const root = resolve(import.meta.dirname, '../..');
const edgeFiles = [
  'src/app/api/share/route.ts',
  'src/app/share/route.ts',
  'src/app/share/[id]/route.ts',
  'src/server/dataset.ts',
  'src/server/share-store.ts',
  'src/server/request-url.ts',
  'src/server/share-page.ts',
  'src/server/og-render.tsx',
  'src/server/og-assets.ts',
];
const nodeRouteFiles = ['src/app/api/og/route.tsx'];

const serverOnlyFiles = [
  'src/server/character-data.ts',
  'src/app/[version]/page.tsx',
  'src/app/[version]/characters/[name]/page.tsx',
];
const serverOnlyGuardFiles = [
  'src/server/character-data.ts',
  'src/server/share-resolution.ts',
];

describe('edge runtime safety', () => {
  it('keeps edge route sources free of Node and CommonJS APIs', () => {
    for (const file of edgeFiles) {
      const source = readFileSync(join(root, file), 'utf8');
      expect(source).not.toContain('node:');
      expect(source).not.toMatch(/require\s*\(/);
      expect(source).not.toContain('new Function');
      expect(source).not.toContain('@vercel/og');
      expect(source).not.toMatch(/public\/data/);
    }
  });

  it('declares edge runtime on all app route handlers', () => {
    for (const file of edgeFiles.filter((item) => item.startsWith('src/app/'))) {
      const source = readFileSync(join(root, file), 'utf8');
      expect(source).toContain("export const runtime = 'edge'");
    }
  });

  it('keeps the OG image route on the Node runtime to avoid Edge bundle limits', () => {
    for (const file of nodeRouteFiles) {
      const source = readFileSync(join(root, file), 'utf8');
      expect(source).toContain("export const runtime = 'nodejs'");
    }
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
    const appFiles = readFileSync(join(root, 'src/app/page.tsx'), 'utf8');
    expect(appFiles).not.toContain('/api/datasets');
    expect(readFileSync(join(root, 'src/app/[version]/page.tsx'), 'utf8')).not.toContain(
      '/api/datasets',
    );
    expect(readFileSync(join(root, 'src/components/GalleryClient.tsx'), 'utf8')).not.toContain(
      '/api/datasets',
    );
  });
});
