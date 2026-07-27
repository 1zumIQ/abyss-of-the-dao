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
  it('keeps the fail-closed enablement gate in the request-time Proxy only', () => {
    const layout = routeSource('./layout.tsx');
    const proxy = routeSource('../../modules/access/server/proxy.ts');

    expect(layout).not.toContain('DAOYUAN_WORKSHOP_ZONE_ENABLED');
    expect(layout).not.toContain('notFound');
    expect(proxy).toContain(
      ".DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true'",
    );
    expect(proxy.indexOf(".DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true'"))
      .toBeLessThan(proxy.indexOf('dependencies.readAccess(request)'));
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
    expect(source).toContain('consumerDirectoryPageEnvelopeSchemaV2');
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
      '../../modules/local-preview/ui/session/WorkshopPreviewPackageIntentActions.tsx',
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
    expect(packagePage).toContain('WorkshopPreviewConsumerPackagePage');
    expect(exactPage).toContain('WorkshopPreviewConsumerExactReleasePage');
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
    const previewComposition = routeSource(
      '../../modules/local-preview/ui/session/WorkshopPreviewRegistryPages.tsx',
    );
    expect(notFound).toContain('WorkshopPreviewConsumerNotFoundRecovery');
    expect(notFound).toContain('<Suspense');
    expect(recovery).toContain('initialProjection={null}');
    expect(recovery).toContain('ConsumerPackagePage');
    expect(recovery).toContain('ConsumerExactReleasePage');
    expect(recovery).toContain('ConsumerPublisherPage');
    expect(previewComposition).toContain(
      'actionSlots={WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS}',
    );
  });

  it('does not stream before public route existence decisions', () => {
    expect(routeExists('./loading.tsx')).toBe(false);
    expect(routeExists('./(consumer)/loading.tsx')).toBe(false);

    for (const dynamicPublicRoute of [
      './(consumer)/packages/loading.tsx',
      './(consumer)/packages/[packageId]/loading.tsx',
      './(consumer)/packages/[packageId]/releases/loading.tsx',
      './(consumer)/packages/[packageId]/releases/[version]/loading.tsx',
      './(consumer)/publishers/loading.tsx',
      './(consumer)/publishers/[publisherId]/loading.tsx',
    ]) {
      expect(routeExists(dynamicPublicRoute)).toBe(false);
    }

    for (const parentLayout of [
      './layout.tsx',
      './(consumer)/layout.tsx',
    ]) {
      expect(routeSource(parentLayout)).not.toContain('<Suspense');
    }

    for (const scopedLoading of [
      './(consumer)/configurations/loading.tsx',
      './(private)/admin/loading.tsx',
      './(private)/create/loading.tsx',
      './(private)/dashboard/loading.tsx',
      './(private)/drafts/loading.tsx',
      './(private)/drafts/[draftId]/loading.tsx',
      './(private)/review/loading.tsx',
    ]) {
      expect(routeExists(scopedLoading)).toBe(true);
    }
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
      routeSource('./(consumer)/configurations/loading.tsx'),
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

  it('owns one Registry session and one lazy Preview boundary on consumer routes', () => {
    const consumerLayout = routeSource('./(consumer)/layout.tsx');
    expect(consumerLayout).toContain('WorkshopConsumerRegistryProvider');
    expect(consumerLayout).toContain('WorkshopPreviewProvider');
    expect(consumerLayout.indexOf('<WorkshopConsumerRegistryProvider>'))
      .toBeLessThan(consumerLayout.indexOf('<WorkshopPreviewProvider>'));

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
      './configurations/[configurationId]/route.ts',
    ]) {
      expect(routeExists(oldOwner)).toBe(false);
    }
    for (const consumerOwner of [
      './(consumer)/page.tsx',
      './(consumer)/packages/[packageId]/page.tsx',
      './(consumer)/packages/[packageId]/releases/[version]/page.tsx',
      './(consumer)/publishers/[publisherId]/page.tsx',
      './(consumer)/configurations/page.tsx',
      './(consumer)/configurations/[configurationId]/route.ts',
    ]) {
      expect(routeExists(consumerOwner)).toBe(true);
    }
  });

  it('isolates session-scoped private data from the anonymous preview runtime', () => {
    const rootLayout = routeSource('./layout.tsx');
    const consumerLayout = routeSource('./(consumer)/layout.tsx');
    const privateLayout = routeSource('./(private)/layout.tsx');
    const tavernPicker = routeSource(
      '../../modules/local-preview/ui/panel/WorkshopTavernSnapshotPicker.tsx',
    );

    expect(rootLayout).not.toContain('WorkshopTavernBridgeLifecycle');
    expect(rootLayout).not.toContain('WorkshopDataScopeBridge');
    expect(consumerLayout).toContain('WorkshopPreviewProvider');
    expect(consumerLayout).not.toContain('WorkshopDataScopeBridge');
    expect(tavernPicker).toContain('useEffect(() => bridge.connect(), [bridge])');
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

  it('pins Registry bytes eagerly but loads Preview transport on first action', () => {
    const provider = routeSource(
      '../../modules/local-preview/ui/session/WorkshopPreviewProvider.tsx',
    );
    const wiring = routeSource(
      '../../modules/local-preview/ui/session/create-workshop-preview-session.ts',
    );
    const registry = routeSource(
      '../../modules/registry/client/consumer-registry-session.ts',
    );
    const consumerLayout = routeSource('./(consumer)/layout.tsx');

    expect(provider).toContain('useSyncExternalStore');
    expect(provider).not.toContain('WorkshopRegistrySnapshotHandle');
    expect(provider).not.toContain('descriptorBytes');
    expect(provider).not.toContain('indexBytes');
    expect(provider).toContain('await import(');
    expect(provider).toContain("'./create-workshop-preview-session'");
    expect(provider).toContain(
      'loadForWorker: registry.copyPinnedBytesForPreview',
    );
    expect(wiring).toContain(
      "new URL('../../worker/workshop-preview.worker.ts', import.meta.url)",
    );
    expect(wiring).not.toContain(
      "'/workshop-static/registry/v1/current.json'",
    );
    expect(registry).toContain(
      "'/workshop-static/registry/v1/current.json'",
    );
    expect(registry).toContain('acceptance.handle.copyDescriptorBytes()');
    expect(registry).toContain('acceptance.handle.copyIndexBytes()');
    expect(consumerLayout).toContain('WorkshopConsumerRegistryProvider');
    expect(wiring).not.toContain('credentials:');
  });

  it('loads the expensive preview graph only when the dock or modal opens', () => {
    const panel = routeSource(
      '../../modules/local-preview/ui/panel/WorkshopPreviewPanel.tsx',
    );
    const panelContent = routeSource(
      '../../modules/local-preview/ui/panel/WorkshopPreviewPanelContent.tsx',
    );
    const lazyDetails = routeSource(
      '../../modules/local-preview/ui/panel/WorkshopPreviewPanelDetailsLazy.tsx',
    );

    expect(panel).not.toContain("from './WorkshopPreviewPanelDetails'");
    expect(panelContent).not.toContain(
      "from './WorkshopPreviewPanelDetails'",
    );
    expect(lazyDetails).toContain(
      "() => import('./WorkshopPreviewPanelDetails')",
    );
    expect(lazyDetails).toContain('ssr: false');
  });

  it('serves configurations as one anonymous generation-independent local shell', () => {
    const page = routeSource('./(consumer)/configurations/page.tsx');
    const loading = routeSource('./(consumer)/configurations/loading.tsx');
    const workspace = routeSource(
      './(consumer)/configurations/LocalPreviewWorkspace.tsx',
    );
    const legacyRedirect = routeSource(
      './(consumer)/configurations/[configurationId]/route.ts',
    );
    const consumerLayout = routeSource('./(consumer)/layout.tsx');
    const globalStyles = routeSource('../globals.css');
    const previewStyles = routeSource(
      '../../modules/local-preview/ui/local-preview.css',
    );

    expect(page).toContain('LocalPreviewWorkspace');
    expect(page).not.toContain('force-dynamic');
    expect(page).not.toContain('searchParams');
    expect(loading).toContain('c-preview-skeleton');
    expect(loading).toContain('c-preview-skeleton__head');
    expect(loading).toContain('c-preview-skeleton__line');
    expect(loading).toContain('c-preview-skeleton__panel');
    expect(workspace).toContain('useWorkshopPreview');
    expect(workspace).toContain('useEphemeralWorkshopPreviewFile(preview.actions)');
    expect(workspace).not.toContain(
      "registrySnapshotSource === 'last-known-good'",
    );
    expect(workspace).not.toContain('fetch(');
    expect(workspace).not.toContain('localStorage');
    expect(workspace).not.toContain('sessionStorage');
    expect(legacyRedirect).toContain('new Response(null');
    expect(legacyRedirect).toContain("Location: '/workshop/configurations'");
    expect(legacyRedirect).toContain('LEGACY_CONFIGURATION_REDIRECT_STATUS');
    expect(legacyRedirect).not.toContain("from 'next/navigation'");
    expect(consumerLayout).toContain(
      "import '@/modules/local-preview/ui/local-preview.css';",
    );
    expect(consumerLayout).toContain(
      "import '@/modules/registry/ui/registry.css';",
    );
    expect(globalStyles).not.toContain('dashboard/dashboard.css');
    expect(globalStyles).not.toContain('registry/ui/registry.css');
    expect(globalStyles).not.toContain('local-preview/ui/local-preview.css');
    expect(previewStyles).toContain('.c-preview-skeleton');

    for (const source of [page, loading, workspace, legacyRedirect]) {
      expect(source).not.toContain('@/modules/configuration');
      expect(source).not.toContain('configuration-page');
      expect(source).not.toContain('loadWorkshopConfiguration');
      expect(source).not.toContain('/api/auth/discord');
      expect(source).not.toContain('ConfigurationCreateForm');
      expect(source).not.toContain('ConfigurationEditor');
    }
  });
});
