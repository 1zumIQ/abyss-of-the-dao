import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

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

  it('loads every page projection from one request-cached verified generation', () => {
    const source = routeSource('./_lib/public-registry.ts');
    const runtime = routeSource('../../modules/registry/server/materialized-runtime.ts');
    expect(source).toContain('loadWorkshopMaterializedRegistryContext');
    expect(source).toContain('loadWorkshopMaterializedReleaseDocument');
    expect(source).toContain('getLatestPackagePage');
    expect(source).toContain('getExactReleasePage');
    expect(source).toContain('getPublisherPage');
    expect(source).not.toContain('getWorkshopRegistryService');
    expect(source).not.toContain('Promise.all');
    expect(runtime).toContain('loadWorkshopMaterializedRegistryContext = cache(');
    expect(runtime).toContain('loadWorkshopMaterializedReleaseDocument = cache(');
    expect(runtime).not.toContain('withWorkshopDb');
    expect(runtime).not.toContain('@/platform/database');
  });

  it('renders availability from the Index without inventing legacy release facts', () => {
    const releaseView = routeSource(
      '../../modules/registry/server-ui/PackageReleaseView.tsx',
    );
    const noInstallView = routeSource(
      '../../modules/registry/server-ui/PackageWithoutInstallableReleaseView.tsx',
    );
    const history = routeSource('../../modules/registry/ui/ReleaseHistory.tsx');
    const packagePage = routeSource('./packages/[packageId]/page.tsx');
    const exactPage = routeSource(
      './packages/[packageId]/releases/[version]/page.tsx',
    );

    expect(releaseView).toContain("release.availability === 'available'");
    expect(releaseView).toContain('这个版本已撤回，禁止新安装');
    expect(releaseView).not.toContain('signingKeyId');
    expect(releaseView).not.toContain('hasReadme');
    expect(noInstallView).toContain('没有可安装版本');
    expect(packagePage).toContain('PackageWithoutInstallableReleaseView');
    expect(exactPage).toContain('latestRelease?.version');
    expect(history).toContain('latestAvailableVersion');
    expect(history).not.toContain('index === 0');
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

  it('drops marketing hero copy and English eyebrows from public pages', () => {
    const sources = [
      routeSource('./page.tsx'),
      routeSource('./not-found.tsx'),
      routeSource('./error.tsx'),
      routeSource('../../modules/registry/server-ui/PackageReleaseView.tsx'),
      routeSource('../../modules/registry/server-ui/PackageWithoutInstallableReleaseView.tsx'),
      routeSource('../../modules/registry/server-ui/ReleaseContentSections.tsx'),
      routeSource('../../modules/registry/ui/PublisherProfile.tsx'),
      routeSource('../../modules/registry/ui/PublisherIdentity.tsx'),
      routeSource('../../modules/registry/ui/ReleaseHistory.tsx'),
    ];
    const removedCopy = [
      '让每个世界',
      'Published packages',
      'Latest release',
      'Historical release',
      'Package notes',
      'Structured content',
      'Resolution graph',
      'Verified artifact',
      'Immutable releases',
      'Community publisher',
      'Official release',
      'Not found',
      'Registry unavailable',
    ];
    for (const source of sources) {
      for (const copy of removedCopy) {
        expect(source).not.toContain(copy);
      }
    }
  });

  it('keeps public pages off the legacy .c-registry-* classes', () => {
    const sources = [
      routeSource('./page.tsx'),
      routeSource('./loading.tsx'),
      routeSource('../../modules/registry/ui/registry.css'),
      routeSource('../../modules/registry/ui/DirectoryFilters.tsx'),
      routeSource('../../modules/registry/ui/DirectoryPagination.tsx'),
      routeSource('../../modules/registry/ui/PackageCard.tsx'),
      routeSource('../../modules/registry/ui/PackageDirectory.tsx'),
      routeSource('../../modules/registry/ui/PublisherIdentity.tsx'),
      routeSource('../../modules/registry/ui/PublisherPagination.tsx'),
      routeSource('../../modules/registry/ui/PublisherProfile.tsx'),
      routeSource('../../modules/registry/ui/RegistryBadge.tsx'),
      routeSource('../../modules/registry/ui/ReleaseHistory.tsx'),
      routeSource('../../modules/registry/server-ui/PackageReleaseView.tsx'),
      routeSource('../../modules/registry/server-ui/PackageWithoutInstallableReleaseView.tsx'),
      routeSource('../../modules/registry/server-ui/ReleaseContentSections.tsx'),
      routeSource('../../modules/registry/server-ui/SafeReadme.tsx'),
    ];
    for (const source of sources) {
      expect(source).not.toContain('c-registry-');
      expect(source).not.toContain('c-directory-hero');
      expect(source).not.toContain('c-package-card');
      expect(source).not.toContain('c-release-section');
      expect(source).not.toContain('c-safe-readme');
      expect(source).not.toContain('c-workshop-loading');
    }
  });
});
