import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../..');
const edgeFiles = [
  'src/app/api/share/route.ts',
  'src/app/api/og/route.tsx',
  'src/app/share/route.ts',
  'src/app/share/[id]/route.ts',
  'src/server/edge-data.ts',
  'src/server/share-store.ts',
  'src/server/request-url.ts',
  'src/server/share-page.ts',
  'src/server/og-render.tsx',
  'src/server/og-assets.ts',
];

describe('edge runtime safety', () => {
  it('keeps edge route sources free of Node and CommonJS APIs', () => {
    for (const file of edgeFiles) {
      const source = readFileSync(join(root, file), 'utf8');
      expect(source, file).not.toMatch(/from ['"]node:/);
      expect(source, file).not.toMatch(/require\s*\(/);
      expect(source, file).not.toContain('new Function');
      expect(source, file).not.toContain('@vercel/og');
      expect(source, file).not.toMatch(/public\/data/);
    }
  });

  it('declares edge runtime on all app route handlers', () => {
    for (const file of edgeFiles.filter((item) => item.startsWith('src/app/'))) {
      const source = readFileSync(join(root, file), 'utf8');
      expect(source, file).toContain("export const runtime = 'edge'");
    }
  });
});
