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

const appRoot = fileURLToPath(new URL('../../..', import.meta.url));
const source = (relative: string) => path.join(appRoot, 'src', relative);
const layout = source('app/[locale]/layout.tsx');
const applauseClientStore = path.join(appRoot, '../../packages/applause/src/client/client-store.ts');
const modalFrameModule = path.join(appRoot, '../../packages/modal/src/frame/index.tsx');
const modalMediaModule = path.join(appRoot, '../../packages/modal/src/media/index.tsx');
const diagnosticsUploadModule = path.join(appRoot, '../../packages/ui/src/components/diagnostics-upload.tsx');
const modalLoadingModule = source('features/modal/loading/ModalLoadingStates.tsx');
const notificationStoreModule = path.join(appRoot, '../../packages/notifications/src/ui/notification-store.ts');
const authPromptModule = source('app/composition/AuthPromptDialog.tsx');
const searchContractsModule = path.join(appRoot, '../../packages/search/src/contracts.ts');
const agentKnowledgeToolsModule = path.join(appRoot, '../../packages/publishing/src/agent-knowledge/ui/tools.ts');
const preferencesUi = (file: string) => source(`features/preferences/${file}`);
const migrationModule = preferencesUi('DomainMigrationImport.tsx');
const migrationBannerModule = preferencesUi('DomainMigrationBanner.tsx');
const runtimeChromeModule = preferencesUi('RuntimeChrome.tsx');
const characterModalModule = source('features/modal/character/CharacterModalShell.tsx');
const workshopLorePageModule = source('features/lore/WorkshopLoreEntryPage.tsx');
const galleryFiltersModule = source('features/gallery/use-gallery-filters.ts');
/** The routes that share the gallery's header, catalog data or modals but are not the gallery. */
const nonGalleryRoutes = [
  'app/[locale]/[version]/fortunes/page.tsx',
  'app/[locale]/[version]/lore/page.tsx',
  'app/[locale]/[version]/lore/[category]/[entry]/page.tsx',
  'app/[locale]/[version]/characters/[name]/page.tsx',
  'app/[locale]/(route-modal)/changelog/page.tsx',
];
/** The Modal and embed forms of an entry, whose bodies their routes render. */
const modalRoutes = [
  'app/[locale]/(route-modal)/@modal/modal/[version]/characters/[name]/page.tsx',
  'app/[locale]/(route-modal)/@modal/modal/[version]/lore/[category]/[entry]/page.tsx',
  'app/[locale]/(route-modal)/@modal/share/page.tsx',
  'app/(embed)/[locale]/embed/(entry)/[version]/characters/[name]/page.tsx',
];

export function wikiCloudflareBuildBoundaries(): Plugin {
  return {
    name: 'wiki-cloudflare-build-boundaries',
    apply: 'build',
    generateBundle(_options, bundle) {
      if (this.environment.name !== 'client') return;
      const chunks = Object.values(bundle).filter(output => output.type === 'chunk');
      const syntaxViolations = findClientSyntaxViolations(chunks);
      if (syntaxViolations.length > 0) {
        throw new Error(`Wiki client JS exceeds the browser syntax baseline:\n${syntaxViolations.join('\n')}`);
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
      if (!browserEntry) throw new Error('Wiki Vinext browser entry is missing');
      const resolveChunk = (fileName: string) => {
        const imported = bundle[fileName];
        return imported?.type === 'chunk' ? imported : undefined;
      };
      const routeEntries = (route: string) => {
        const routeSource = source(route);
        const layouts = layoutSources.filter(file => (
          routeSource.startsWith(`${path.dirname(file)}${path.sep}`)
        ));
        return [browserEntry, ...clientChunksForRoutes(graph, [...layouts, routeSource], chunks)];
      };
      // vinext includes the global error boundary even on a successful render.
      const rootEntries = [browserEntry, ...clientChunksForRoutes(graph, [layout, source('app/global-error.tsx')], chunks)];
      const forbiddenRoot = findStaticClosureModule(rootEntries, resolveChunk, id => (
        isBundledPackage(id, '@orama/orama')
        || isBundledPackage(id, 'semver')
        || id.split('?', 1)[0] === applauseClientStore
        || id.split('?', 1)[0] === migrationModule
        || id.split('?', 1)[0] === modalFrameModule
        || id.split('?', 1)[0] === diagnosticsUploadModule
        || id.split('?', 1)[0] === modalMediaModule
        || id.split('?', 1)[0] === modalLoadingModule
        || id.split('?', 1)[0] === notificationStoreModule
        || id.split('?', 1)[0] === authPromptModule
        || id.split('?', 1)[0] === agentKnowledgeToolsModule
        || id.split('?', 1)[0] === migrationBannerModule
        // Dropped only while Content declares no import side effects and no root code names a DLC.
        || id.includes('/content/src/workshop-identity/generated.')
      ));
      if (forbiddenRoot) throw new Error(`Wiki root initial JS contains deferred code: ${forbiddenRoot}`);
      // An embed is a cold document inside another site, which shows none of the Wiki's own.
      const siteOnly = findStaticClosureModule(
        routeEntries('app/(embed)/[locale]/embed/applause/page.tsx'),
        resolveChunk,
        id => id.includes('/packages/notifications/') || id.includes('/ui/src/components/mobile-shell.tsx'),
      );
      if (siteOnly) throw new Error(`Wiki applause embed initial JS contains site chrome: ${siteOnly}`);
      const versionOnly = findStaticClosureModule(
        routeEntries('app/[locale]/(route-modal)/vws/characters/page.tsx'),
        resolveChunk,
        id => id.includes('/packages/applause/src/ui/') || id.includes('/packages/world-map/src/'),
      );
      if (versionOnly) throw new Error(`Workshop gallery initial JS contains game version controls: ${versionOnly}`);
      const homeEntries = routeEntries('app/[locale]/page.tsx');
      if (findStaticClosureModule(homeEntries, resolveChunk, id => id.split('?', 1)[0] === migrationModule)) {
        throw new Error('Wiki home initial JS contains the migration client entry');
      }
      if (!findStaticClosureModule(rootEntries, resolveChunk, id => id.split('?', 1)[0] === runtimeChromeModule)) {
        throw new Error('Wiki root layout must retain RuntimeChrome');
      }
      for (const route of nonGalleryRoutes) {
        if (findStaticClosureModule(routeEntries(route), resolveChunk, id => id.split('?', 1)[0] === galleryFiltersModule)) {
          throw new Error(`Wiki ${route} initial JS contains the gallery filter engine`);
        }
      }
      for (const route of ['app/[locale]/(route-modal)/[version]/(gallery)/page.tsx', ...nonGalleryRoutes, ...modalRoutes]) {
        const deferred = findStaticClosureModule(routeEntries(route), resolveChunk, id => (
          isBundledPackage(id, 'vaul')
          // A stored page carries its rendered body; the parser loads for a search, a copy or another release.
          || isBundledPackage(id, 'react-markdown')
          || id.split('?', 1)[0] === searchContractsModule
        ));
        if (deferred) throw new Error(`Wiki ${route} initial JS contains deferred code: ${deferred}`);
      }
      // A page that renders one member of a vinext client reference group loads all of them.
      for (const chunk of chunks) {
        if (!Object.keys(chunk.modules).some(id => id.includes('virtual:vinext-client-reference-group-'))) continue;
        if ([characterModalModule, workshopLorePageModule].every(module => (
          findStaticClosureModule([chunk], resolveChunk, id => id.split('?', 1)[0] === module)
        ))) {
          throw new Error(`Wiki client reference group ${chunk.fileName} joins the character Modal and the Workshop Lore page`);
        }
      }
      if (!findStaticClosureModule(routeEntries('app/[locale]/migrate/page.tsx'), resolveChunk, id => id.split('?', 1)[0] === migrationModule)) {
        throw new Error('Wiki migration page must retain its migration client entry');
      }
      this.info('Wiki Cloudflare initial client dependency boundaries passed');
    },
  };
}
