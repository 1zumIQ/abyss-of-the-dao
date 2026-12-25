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
const draft = 'app/workshop/[locale]/(site)/(private)/drafts/[draftId]';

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
      for (const [root, route, packages] of [
        [consumer, 'page.tsx', ['react-markdown', '@codemirror', '@sentry']],
        [consumer, 'configurations/page.tsx', ['@zip.js/zip.js', 'postcss', 'postcss-value-parser', '@sentry']],
        // Draft pages load the text editors and the script parser only once an author needs them.
        [draft, 'basic/page.tsx', ['@codemirror', 'acorn']],
        [draft, 'entries/page.tsx', ['@codemirror', 'acorn']],
        [draft, 'assets/page.tsx', ['@codemirror', 'acorn']],
        [draft, 'opening-presets/page.tsx', ['@codemirror', '@dnd-kit', 'acorn']],
        [draft, 'release/page.tsx', ['@codemirror', '@dnd-kit', 'acorn']],
      ] as const) {
        const routeSource = source(`${root}/${route}`);
        const layouts = layoutSources.filter(file => (
          routeSource.startsWith(`${path.dirname(file)}${path.sep}`)
        ));
        const entries = [browserEntry, ...clientChunksForRoutes(graph, [...layouts, routeSource], chunks)];
        const forbidden = findStaticClosureModule(entries, fileName => {
          const imported = bundle[fileName];
          return imported?.type === 'chunk' ? imported : undefined;
        }, id => (
          packages.some(name => isBundledPackage(id, name))
          || (route === 'configurations/page.tsx' && id.includes('/workshop-dymod/transport-verifier'))
          // The directory's Preview dock loads its configuration workbench only when it opens.
          || (route === 'page.tsx' && id.includes('/previewer/src/workshop/panel/PreviewDockWorkbench'))
        ));
        if (forbidden) throw new Error(`Workshop ${route} initial JS contains deferred code: ${forbidden}`);
      }
      this.info('Workshop Cloudflare initial client dependency boundaries passed');
    },
  };
}
