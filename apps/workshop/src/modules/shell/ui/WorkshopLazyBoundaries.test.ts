import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

function source(relativePath: string): string {
  return readFileSync(
    fileURLToPath(new URL(relativePath, import.meta.url)),
    'utf8',
  );
}

describe('Workshop eager client boundaries', () => {
  it('keeps the independent root shell off broad and Tavern runtime entries', () => {
    const rootLayout = source('../../../app/workshop/layout.tsx');
    const header = source('./WorkshopHeader.tsx');
    const badge = source('./WorkshopTavernConnectionBadge.tsx');
    const slot = source(
      '../../local-preview/ui/session/WorkshopTavernConnectionBadgeSlot.tsx',
    );
    const subscriber = source(
      '../../local-preview/ui/session/WorkshopTavernConnectionStatusSubscriber.tsx',
    );
    const embedMode = source('./useWorkshopEmbedMode.tsx');
    const runtimeEnvironment = source(
      '../../local-preview/client/workshop-runtime-environment.ts',
    );

    expect(rootLayout).toContain(
      "@/modules/authoring/ui/state/workshop-history-tracker",
    );
    expect(rootLayout).toContain("@/modules/shell/ui/WorkshopShell");
    expect(rootLayout).toContain(
      "@/modules/shell/ui/useWorkshopBrowserAuth",
    );
    expect(rootLayout).not.toMatch(/from ['"]@\/modules\/authoring\/ui['"]/u);
    expect(rootLayout).not.toMatch(/from ['"]@\/modules\/shell\/ui['"]/u);
    expect(rootLayout).toContain(
      '@/modules/local-preview/ui/session/WorkshopTavernConnectionBadgeSlot',
    );

    expect(header).not.toContain('@/modules/local-preview/client');
    expect(header).toContain('{brandAccessory}');
    expect(badge).not.toContain('@/modules/local-preview');
    expect(slot).toContain(
      "import('./WorkshopTavernConnectionStatusSubscriber')",
    );
    expect(slot).not.toContain(
      '@/modules/local-preview/client/tavern-bridge',
    );
    expect(subscriber).toContain(
      '@/modules/local-preview/client/tavern-bridge',
    );
    expect(subscriber).not.toContain('.connect(');

    expect(embedMode).not.toContain('@/modules/local-preview');
    expect(embedMode).toContain('useSyncExternalStore');
    expect(runtimeEnvironment).toContain(
      '@/modules/shell/ui/useWorkshopEmbedMode',
    );
  });

  it('loads graph UI through one exact lazy surface without broad barrels', () => {
    const graphSurface = source(
      '../../local-preview/ui/panel/WorkshopPreviewGraphSurface.tsx',
    );
    const graphSurfaceEntry = source(
      '../../local-preview/ui/components/LocalPreviewGraphSurface.tsx',
    );
    const graph = source(
      '../../local-preview/ui/components/LocalPreviewGraph.tsx',
    );
    const graphExplorer = source(
      '../../local-preview/ui/panel/WorkshopPreviewGraphExplorer.tsx',
    );
    const workspace = source(
      '../../../app/workshop/(consumer)/configurations/LocalPreviewWorkspace.tsx',
    );

    expect(graphSurface).toContain(
      "import('@/modules/local-preview/ui/components/LocalPreviewGraphSurface')",
    );
    expect(graphSurface).not.toContain(
      "import('@/modules/local-preview/ui/components')",
    );
    expect(graphSurfaceEntry).toContain("from './LocalPreviewGraph'");
    expect(graphSurfaceEntry).toContain(
      "from './LocalPreviewSelectedNodeInspector'",
    );
    expect(graphSurfaceEntry).not.toContain('LocalPreviewUnifiedDiff');
    expect(graphSurfaceEntry).not.toContain('LocalPreviewEntryContentDiff');
    expect(graph).not.toContain('LocalPreviewSelectedNodeInspector');
    expect(graph).not.toContain('LocalPreviewNodeInspector');
    expect(graph).not.toContain('LocalPreviewUnifiedDiff');
    expect(graph).not.toContain('LocalPreviewEntryContentDiff');
    expect(graphExplorer).toContain(
      '@/modules/local-preview/ui/components/LocalPreviewGraphSurface',
    );
    expect(graphExplorer).not.toMatch(
      /from ['"]@\/modules\/local-preview\/ui\/components['"]/u,
    );
    expect(workspace).toContain(
      '@/modules/local-preview/ui/components/LocalPreviewUnifiedDiff',
    );
    expect(workspace).not.toMatch(
      /from ['"]@\/modules\/local-preview\/ui\/components['"]/u,
    );
  });
});
