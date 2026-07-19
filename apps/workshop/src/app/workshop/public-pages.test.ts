import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from '@jest/globals';

function routeSource(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8');
}

describe('Workshop public page delivery', () => {
  it('fails the whole Workshop page tree closed before rendering the product shell', () => {
    const source = routeSource('./layout.tsx');
    expect(source.indexOf("DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true'")).toBeGreaterThan(-1);
    expect(source.indexOf("DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true'"))
      .toBeLessThan(source.indexOf('<WorkshopShell>'));
  });

  it('uses direct server composition instead of fetching its own Registry APIs', () => {
    const sources = [
      routeSource('./page.tsx'),
      routeSource('./packages/[packageId]/page.tsx'),
      routeSource('./packages/[packageId]/releases/[version]/page.tsx'),
      routeSource('./publishers/[publisherId]/page.tsx'),
    ];
    for (const source of sources) {
      expect(source).toContain('public-registry');
      expect(source).not.toContain('fetch(');
      expect(source).not.toContain('dangerouslySetInnerHTML');
    }
  });

  it('loads every page aggregate through one Registry read transaction', () => {
    const source = routeSource('./_lib/public-registry.ts');
    expect(source).toContain('getLatestPackagePage');
    expect(source).toContain('getExactReleasePage');
    expect(source).toContain('getPublisherPage');
    expect(source).not.toContain('Promise.all');
  });

  it('keeps static Registry and shell presentation out of the client boundary', () => {
    expect(routeSource('../../modules/registry/domain/presentation.ts'))
      .not.toContain("'use client'");
    expect(routeSource('../../modules/shell/ui/index.ts'))
      .toContain("'use client'");
    expect(routeSource('../../modules/registry/ui/index.ts'))
      .not.toContain("'use client'");
    expect(routeSource('../../modules/shell/static-ui/index.ts'))
      .not.toContain("'use client'");
    expect(routeSource('../../modules/registry/server-ui/index.ts'))
      .toContain("import 'server-only'");
  });

  it('keeps public details and exact historical releases on separate routes', () => {
    expect(routeSource('./packages/[packageId]/page.tsx'))
      .toContain('loadLatestPublicPackage');
    expect(routeSource('./packages/[packageId]/releases/[version]/page.tsx'))
      .toContain('loadExactPublicPackageRelease');
  });
});
