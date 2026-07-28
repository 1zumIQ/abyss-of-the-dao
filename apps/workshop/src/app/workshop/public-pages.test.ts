import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

function source(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8');
}

describe('Workshop public page loading boundaries', () => {
  it('shares one request-cached verified Registry generation across page projections', () => {
    const publicRegistry = source('./_lib/public-registry.ts');
    const runtime = source('../../modules/registry/server/materialized-runtime.ts');

    expect(publicRegistry).toContain('loadWorkshopMaterializedRegistryContext');
    expect(publicRegistry).not.toContain('loadWorkshopMaterializedReleaseDocument');
    expect(publicRegistry).not.toContain('getWorkshopRegistryService');
    expect(runtime).toContain('loadWorkshopMaterializedRegistryContext = cache(');
    expect(runtime).toContain('loadWorkshopMaterializedReleaseDocument = cache(');
  });

  it('owns one Registry session and one Preview session at the consumer layout', () => {
    const consumerLayout = source('./(consumer)/layout.tsx');
    const providerOrder = [
      consumerLayout.indexOf('<WorkshopConsumerRegistryProvider>'),
      consumerLayout.indexOf('<WorkshopPreviewProvider>'),
    ];

    expect(providerOrder[0]).toBeGreaterThan(-1);
    expect(providerOrder[1]).toBeGreaterThan(providerOrder[0] ?? -1);
    for (const nonConsumerLayout of [
      './layout.tsx',
      './(private)/layout.tsx',
      './(private)/admin/layout.tsx',
      './(private)/create/layout.tsx',
      './(private)/dashboard/layout.tsx',
      './(private)/drafts/layout.tsx',
      './(private)/review/layout.tsx',
    ]) {
      expect(source(nonConsumerLayout)).not.toContain('WorkshopPreviewProvider');
    }
  });

  it('loads Preview transport only after the first Preview action', () => {
    const provider = source(
      '../../modules/local-preview/ui/session/WorkshopPreviewProvider.tsx',
    );
    const wiring = source(
      '../../modules/local-preview/ui/session/create-workshop-preview-session.ts',
    );

    expect(provider).toContain('await import(');
    expect(provider).toContain("'./create-workshop-preview-session'");
    expect(provider).toContain('loadForWorker: registry.copyPinnedBytesForPreview');
    expect(wiring).toContain(
      "new URL('../../worker/workshop-preview.worker.ts', import.meta.url)",
    );
    expect(wiring).not.toContain(
      "'/workshop-static/registry/v1/current.json'",
    );
  });

  it('loads the expensive Preview graph only when its details surface opens', () => {
    const panel = source(
      '../../modules/local-preview/ui/panel/WorkshopPreviewPanel.tsx',
    );
    const panelContent = source(
      '../../modules/local-preview/ui/panel/WorkshopPreviewPanelContent.tsx',
    );
    const lazyDetails = source(
      '../../modules/local-preview/ui/panel/WorkshopPreviewPanelDetailsLazy.tsx',
    );

    expect(panel).not.toContain("from './WorkshopPreviewPanelDetails'");
    expect(panelContent).not.toContain(
      "from './WorkshopPreviewPanelDetails'",
    );
    expect(lazyDetails).toContain(
      "() => import('./WorkshopPreviewPanelDetails')",
    );
  });
});
