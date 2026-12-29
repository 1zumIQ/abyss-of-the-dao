import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { findClientSyntaxViolations } from '@daoyuan/build-analysis/client-syntax-baseline';
import { buildImportGraph } from '@daoyuan/build-analysis/import-graph';
import {
  clientChunksForRoutes,
  findStaticClosureModule,
  isBundledPackage,
} from '@daoyuan/build-analysis/static-chunk-closure';
import type { Plugin } from 'vite';

const appRoot = fileURLToPath(new URL('../..', import.meta.url));
const source = (relative: string) => path.join(appRoot, 'src', relative);
const consumer = 'app/workshop/[locale]/(site)/(consumer)';
const registry = `${consumer}/(registry)`;
const accessGate = 'app/workshop/[locale]/(access-gate)/access-gate';
const create = 'app/workshop/[locale]/(site)/(private)/create';
const draft = 'app/workshop/[locale]/(site)/(private)/drafts/[draftId]';
const embed = 'app/workshop/[locale]/(embed)/embed';
const tavernProtocol = '/domain/src/tavern/contracts.';

export function workshopCloudflareClientBoundaries(): Plugin {
  return {
    name: 'workshop-cloudflare-client-boundaries',
    apply: 'build',
    generateBundle(_options, bundle) {
      if (this.environment.name !== 'client') return;
      const chunks = Object.values(bundle).filter(output => output.type === 'chunk');
      const syntaxViolations = findClientSyntaxViolations(chunks);
      if (syntaxViolations.length > 0) {
        throw new Error(`Workshop client JS exceeds the browser syntax baseline:\n${syntaxViolations.join('\n')}`);
      }
      // The preview Worker parses each projection; the page only reads it. Workers are separate bundles.
      const projectionSchemaChunk = chunks.find(chunk => Object.keys(chunk.modules).some(
        moduleId => moduleId.includes('/previewer/src/view-model/projection-schema'),
      ));
      if (projectionSchemaChunk) {
        throw new Error(`Workshop page JS ${projectionSchemaChunk.fileName} contains the preview projection schema`);
      }
      const graph = buildImportGraph({
        projectRoot: path.resolve(appRoot, '../..'),
        tsconfigPath: path.join(appRoot, 'tsconfig.json'),
        sourceRoots: [path.join(appRoot, 'src'), 'packages'],
      });
      const layoutSources = [...graph.nodes.keys()].filter(file => path.basename(file) === 'layout.tsx');
      const browserEntry = chunks.find(chunk => Object.keys(chunk.modules).some(
        moduleId => moduleId.includes('virtual:vinext-app-browser-entry'),
      ));
      if (!browserEntry) throw new Error('Workshop Vinext browser entry is missing');
      for (const [root, route, packages, modules] of [
        [registry, 'page.tsx', ['react-markdown', '@codemirror', '@sentry'], [
          // The session reads action status. Only a loaded bridge needs the snapshot and plan codecs.
          tavernProtocol,
          // The directory's Preview dock loads its configuration workbench and model only when it needs them.
          '/previewer/src/workshop/panel/PreviewDockWorkbench',
          '/previewer/src/view-model/contracts.',
        ]],
        // A README and an opened entry load their Markdown code themselves.
        [registry, 'packages/[packageId]/page.tsx', ['react-markdown', 'micromark'], []],
        [registry, 'packages/[packageId]/releases/[version]/page.tsx', ['react-markdown', 'micromark'], []],
        [registry, 'share/[id]/page.tsx', ['react-markdown', 'micromark'], []],
        [consumer, 'configurations/page.tsx', ['@zip.js/zip.js', 'postcss', 'postcss-value-parser', '@sentry'], [
          '/workshop-dymod/transport-verifier',
          '/_components/RegistryActionsProvider.',
          '/previewer/src/workshop/panel/PreviewPanel.',
        ]],
        ['app/workshop/[locale]/(site)/(private)/review/submissions/[submissionId]', 'page.tsx', ['react-markdown', 'micromark'], []],
        // Only consumer pages talk to Tavern. The schemas its host protocol shares are leaves beside it.
        [create, 'page.tsx', [], [tavernProtocol]],
        [create, 'dlc/page.tsx', [], [tavernProtocol]],
        [create, 'character/page.tsx', [], [tavernProtocol]],
        [accessGate, 'preparing/page.tsx', ['@unpic/react'], [tavernProtocol, '/ui/src/components/toast.']],
        [embed, 'access-gate/[state]/page.tsx', ['@unpic/react'], [tavernProtocol, '/ui/src/components/toast.']],
        [embed, 'opening-presets/page.tsx', [], [tavernProtocol]],
        [embed, 'packages/[packageId]/releases/[version]/entries/[entryId]/page.tsx', [], [tavernProtocol]],
        // Draft pages load the text editors and the script parser only once an author needs them.
        [draft, 'basic/page.tsx', ['@codemirror', 'acorn'], []],
        [draft, 'entries/page.tsx', ['@codemirror', 'acorn'], []],
        [draft, 'assets/page.tsx', ['@codemirror', 'acorn'], []],
        [draft, 'opening-presets/page.tsx', ['@codemirror', '@dnd-kit', 'acorn'], []],
        [draft, 'release/page.tsx', ['@codemirror', '@dnd-kit', 'acorn'], []],
      ] as const) {
        const routeSource = source(`${root}/${route}`);
        const layouts = layoutSources.filter(file => (
          routeSource.startsWith(`${path.dirname(file)}${path.sep}`)
        ));
        const entries = [browserEntry, ...clientChunksForRoutes(graph, [source('app/global-error.tsx'), ...layouts, routeSource], chunks)];
        const forbidden = findStaticClosureModule(entries, fileName => {
          const imported = bundle[fileName];
          return imported?.type === 'chunk' ? imported : undefined;
        }, id => (
          packages.some(name => isBundledPackage(id, name))
          || modules.some(part => id.includes(part))
          // Only a signed-in reader loads the notification store and its codecs.
          || id.includes('/notifications/src/ui/notification-store')
        ));
        if (forbidden) throw new Error(`Workshop ${root}/${route} initial JS contains deferred code: ${forbidden}`);
      }
      this.info('Workshop Cloudflare initial client dependency boundaries passed');
    },
  };
}
