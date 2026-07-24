import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

function routeSource(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8');
}

function routeExists(relativePath: string): boolean {
  return existsSync(fileURLToPath(new URL(relativePath, import.meta.url)));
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
      routeSource('./(consumer)/page.tsx'),
      routeSource('./(consumer)/packages/[packageId]/page.tsx'),
      routeSource('./(consumer)/packages/[packageId]/releases/[version]/page.tsx'),
      routeSource('./(consumer)/publishers/[publisherId]/page.tsx'),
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
    expect(source).toContain('getConsumerDirectoryPage');
    expect(source).toContain('getConsumerPackagePage');
    expect(source).toContain('getConsumerExactReleasePage');
    expect(source).toContain('getConsumerPublisherPage');
    expect(source).toContain('consumerDirectoryPageEnvelopeSchemaV1');
    expect(source).not.toContain('loadWorkshopMaterializedReleaseDocument');
    expect(source).not.toContain('getWorkshopRegistryService');
    expect(source).not.toContain('Promise.all');
    expect(runtime).toContain('loadWorkshopMaterializedRegistryContext = cache(');
    expect(runtime).toContain('loadWorkshopMaterializedReleaseDocument = cache(');
    expect(runtime).not.toContain('withWorkshopDb');
    expect(runtime).not.toContain('@/platform/database');
  });

  it('renders availability from the Index without inventing legacy release facts', () => {
    const releaseView = routeSource(
      '../../modules/registry/ui/client/ConsumerReleaseView.tsx',
    );
    const packageClient = routeSource(
      '../../modules/registry/ui/client/ConsumerPackagePage.tsx',
    );
    const intentActions = routeSource(
      '../../modules/registry/ui/client/PackageIntentActions.tsx',
    );
    const history = routeSource('../../modules/registry/ui/ReleaseHistory.tsx');
    const packagePage = routeSource('./(consumer)/packages/[packageId]/page.tsx');
    const exactPage = routeSource(
      './(consumer)/packages/[packageId]/releases/[version]/page.tsx',
    );

    expect(releaseView).toContain("release.availability === 'available'");
    expect(releaseView).toContain('这个版本已撤回');
    expect(releaseView).not.toContain('signingKeyId');
    expect(releaseView).not.toContain('hasReadme');
    expect(releaseView).not.toContain('downloadUrl');
    expect(packageClient).toContain('ConsumerPackageWithoutInstallableReleaseView');
    expect(intentActions).toContain("availability === 'available'");
    expect(packagePage).toContain('ConsumerPackagePage');
    expect(exactPage).toContain('ConsumerExactReleasePage');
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
    expect(routeSource('./(consumer)/packages/[packageId]/page.tsx'))
      .toContain('loadLatestPublicPackage');
    expect(routeSource('./(consumer)/packages/[packageId]/releases/[version]/page.tsx'))
      .toContain('loadExactPublicPackageRelease');
  });

  it('keeps HTTP 404 rendering while allowing the pinned browser Index to recover', () => {
    const notFound = routeSource('./(consumer)/not-found.tsx');
    const recovery = routeSource(
      '../../modules/registry/ui/client/ConsumerNotFoundRecovery.tsx',
    );
    expect(notFound).toContain('ConsumerNotFoundRecovery');
    expect(notFound).toContain('<Suspense');
    expect(recovery).toContain('initialProjection={null}');
    expect(recovery).toContain('ConsumerPackagePage');
    expect(recovery).toContain('ConsumerExactReleasePage');
    expect(recovery).toContain('ConsumerPublisherPage');
  });

  it('submits public filters through the Next client router', () => {
    const filters = routeSource('../../modules/registry/ui/DirectoryFilters.tsx');
    expect(filters).toContain("import Form from 'next/form'");
    expect(filters).toContain('<Form');
    expect(filters).not.toContain('method="get"');
    expect(filters).not.toContain('<form');
  });

  it('keeps public filters in one compact responsive row', () => {
    const styles = routeSource('../../modules/registry/ui/registry.css');
    expect(styles).toContain('flex-wrap: nowrap');
    expect(styles).toContain('.c-pub-filters__search');
    expect(styles).toContain('min-width: 0');
    expect(styles).toContain('width: clamp(6.5rem, 24vw, 7.5rem)');
  });

  it('drops marketing hero copy and English eyebrows from public pages', () => {
    const sources = [
      routeSource('./(consumer)/page.tsx'),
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
      routeSource('./(consumer)/page.tsx'),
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

  it('owns one anonymous preview session only inside consumer routes', () => {
    const consumerLayout = routeSource('./(consumer)/layout.tsx');
    expect(consumerLayout).toContain('WorkshopPreviewProvider');

    for (const nonConsumerLayout of [
      './layout.tsx',
      './(private)/layout.tsx',
      './(private)/admin/layout.tsx',
      './(private)/create/layout.tsx',
      './(private)/dashboard/layout.tsx',
      './(private)/drafts/layout.tsx',
      './(private)/review/layout.tsx',
    ]) {
      expect(routeSource(nonConsumerLayout)).not.toContain(
        'WorkshopPreviewProvider',
      );
    }

    for (const oldOwner of [
      './page.tsx',
      './packages/[packageId]/page.tsx',
      './packages/[packageId]/releases/[version]/page.tsx',
      './publishers/[publisherId]/page.tsx',
      './configurations/page.tsx',
      './configurations/[configurationId]/page.tsx',
    ]) {
      expect(routeExists(oldOwner)).toBe(false);
    }
    for (const consumerOwner of [
      './(consumer)/page.tsx',
      './(consumer)/packages/[packageId]/page.tsx',
      './(consumer)/packages/[packageId]/releases/[version]/page.tsx',
      './(consumer)/publishers/[publisherId]/page.tsx',
      './(consumer)/configurations/page.tsx',
      './(consumer)/configurations/[configurationId]/page.tsx',
    ]) {
      expect(routeExists(consumerOwner)).toBe(true);
    }
  });

  it('isolates session-scoped private data from the anonymous preview runtime', () => {
    const rootLayout = routeSource('./layout.tsx');
    const consumerLayout = routeSource('./(consumer)/layout.tsx');
    const privateLayout = routeSource('./(private)/layout.tsx');

    expect(rootLayout).toContain('WorkshopTavernBridgeLifecycle');
    expect(rootLayout).not.toContain('WorkshopDataScopeBridge');
    expect(consumerLayout).toContain('WorkshopPreviewProvider');
    expect(consumerLayout).not.toContain('WorkshopDataScopeBridge');
    expect(privateLayout.match(/<WorkshopDataScopeBridge>/gu)).toHaveLength(1);

    for (const privateRoute of [
      'admin',
      'create',
      'dashboard',
      'drafts',
      'review',
    ]) {
      const groupedLayout = `./(private)/${privateRoute}/layout.tsx`;
      expect(routeExists(groupedLayout)).toBe(true);
      expect(routeSource(groupedLayout)).not.toContain(
        'WorkshopDataScopeBridge',
      );
      expect(routeExists(`./${privateRoute}/layout.tsx`)).toBe(false);
    }
  });

  it('keeps preview transport details behind the bounded session context', () => {
    const provider = routeSource(
      '../../modules/local-preview/ui/session/WorkshopPreviewProvider.tsx',
    );
    const wiring = routeSource(
      '../../modules/local-preview/ui/session/create-workshop-preview-session.ts',
    );

    expect(provider).toContain('useSyncExternalStore');
    expect(provider).not.toContain('WorkshopRegistrySnapshotHandle');
    expect(provider).not.toContain('descriptorBytes');
    expect(provider).not.toContain('indexBytes');
    expect(wiring).toContain(
      "new URL('../../worker/workshop-preview.worker.ts', import.meta.url)",
    );
    expect(wiring).toContain(
      "'/workshop-static/registry/v1/current.json'",
    );
    expect(wiring).toContain('handle.copyDescriptorBytes()');
    expect(wiring).toContain('handle.copyIndexBytes()');
    expect(wiring).not.toContain('credentials:');
  });

  it('serves configurations as one anonymous generation-independent local shell', () => {
    const page = routeSource('./(consumer)/configurations/page.tsx');
    const loading = routeSource('./(consumer)/configurations/loading.tsx');
    const workspace = routeSource(
      './(consumer)/configurations/LocalPreviewWorkspace.tsx',
    );
    const legacyDetail = routeSource(
      './(consumer)/configurations/[configurationId]/page.tsx',
    );
    const globalStyles = routeSource('../globals.css');
    const previewStyles = routeSource(
      '../../modules/local-preview/ui/local-preview.css',
    );

    expect(page).toContain('LocalPreviewWorkspace');
    expect(page).toContain('c-preview-privacy-note');
    expect(page).not.toContain('force-dynamic');
    expect(page).not.toContain('searchParams');
    expect(loading).toContain('c-preview-skeleton');
    expect(loading).toContain('c-preview-skeleton__head');
    expect(loading).toContain('c-preview-skeleton__line');
    expect(loading).toContain('c-preview-skeleton__panel');
    expect(workspace).toContain('useWorkshopPreview');
    expect(workspace).toContain('useEphemeralWorkshopPreviewFile(preview.actions)');
    expect(workspace).toContain("registrySnapshotSource === 'last-known-good'");
    expect(workspace).not.toContain('fetch(');
    expect(workspace).not.toContain('localStorage');
    expect(workspace).not.toContain('sessionStorage');
    expect(legacyDetail).toContain("redirect('/workshop/configurations')");
    expect(globalStyles).toContain(
      '@import "../modules/local-preview/ui/local-preview.css";',
    );
    expect(previewStyles).toContain('.c-preview-privacy-note');
    expect(previewStyles).toContain('.c-preview-skeleton');

    for (const source of [page, loading, workspace, legacyDetail]) {
      expect(source).not.toContain('@/modules/configuration');
      expect(source).not.toContain('configuration-page');
      expect(source).not.toContain('loadWorkshopConfiguration');
      expect(source).not.toContain('/api/auth/discord');
      expect(source).not.toContain('ConfigurationCreateForm');
      expect(source).not.toContain('ConfigurationEditor');
    }
  });
});
