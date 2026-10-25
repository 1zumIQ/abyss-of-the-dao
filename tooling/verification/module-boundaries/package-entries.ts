import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ModuleRuntimeKind, PublicEntryDefinition } from './config';

/**
 * Public entries whose location is defined by a package exports map are
 * derived from that package.json at module load, so the registered import
 * surface cannot drift from what consumers can actually import. Adding an
 * export to the package automatically registers it as a boundary entry here.
 */
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

type ExportSource = {
  /** key under which the derived entries are returned */
  name: string;
  packageJsonPath: string;
  idPrefix: string;
  importPrefix: string;
  runtimeKind: ModuleRuntimeKind | ((key: string, target: string) => ModuleRuntimeKind);
  toId?: (key: string, target: string) => string;
  idMap?: Record<string, string>;
  skip?: (key: string, target: string) => boolean;
  /**
   * 'file' registers every export key as its own entry.
   * 'directory' groups a main export with sibling files under the same
   * directory as additional entries, so one directory exposes one boundary
   * entry with multiple import paths.
   * 'package' makes the whole `src` tree of a single-capability package one
   * area whose exports are its public entries.
   */
  grouping: 'file' | 'directory' | 'package';
};

const defaultToId = (prefix: string) => (key: string) =>
  `${prefix}.${key.slice(2).replace(/\.[^./]*$/, '').replaceAll('/', '-')}`;

const contentKinds: Record<string, ModuleRuntimeKind> = {
  './embed/ui/modal-bridge': 'client',
  './embed/ui/status': 'client',
  './modal/layout': 'browser-safe',
  './modal/entry': 'client',
  './modal/frame': 'client',
  './modal/media': 'client',
  './modal/portrait-controls': 'client',
  './modal/vertical-cover': 'client',
  './terms/popover/markdown': 'client',
};

const dataKinds: Record<string, ModuleRuntimeKind> = {
  './server': 'server',
  './image-normalizer': 'server',
  './paths': 'build',
  './term-summaries': 'build',
  './term-summaries/generate': 'build',
  './version-definitions': 'build',
};

const applauseKind = (key: string): ModuleRuntimeKind => {
  // Redis script constants feed the Lua source generator.
  if (key === './build') return 'build';
  if (key.startsWith('./server/')) return 'server';
  if (key === './widget') return 'widget';
  return key.startsWith('./client/') || key.startsWith('./ui') ? 'client' : 'browser-safe';
};

/** Client-store implementations that App tests drive directly; they are test-support entries. */
const applauseTestSupportKeys = new Set(['./client/inert-store', './client/store']);

// Message catalogs in `src/ui` stay browser-safe; components are client code.
const previewerKind = (key: string): ModuleRuntimeKind => (
  key === './ui/components' || key.startsWith('./ui/components/') ? 'client' : 'browser-safe'
);

// Share storage, link creation and OG rendering are server capabilities.
const sharingKind = (key: string): ModuleRuntimeKind => {
  if (key === './server' || key === './og') return 'server';
  return key.startsWith('./client') || key.startsWith('./ui') ? 'client' : 'browser-safe';
};

const cardDataKinds: Record<string, ModuleRuntimeKind> = {
  './opening/build': 'build',
};

/** One entry per capability directory: `src/dymod/contracts.ts` and `src/dymod/media-types.ts` form `domain.dymod`. */
const capabilityDirectoryId = (prefix: string) => (_key: string, target: string) => (
  `${prefix}.${path.posix.dirname(target).replace(/^packages\/[^/]+\/src\/?/u, '').replaceAll('/', '.')}`
);

const sources: ExportSource[] = [
  {
    name: 'content',
    packageJsonPath: 'packages/content/package.json',
    idPrefix: 'content',
    importPrefix: '@daoyuan/content',
    runtimeKind: (key) => contentKinds[key] ?? 'browser-safe',
    toId: (key) => `content.${key.slice(2).replaceAll('/', '.')}`,
    idMap: {
      './embed/protocol/messages': 'content.embed.protocol',
    },
    skip: (key) => key === './terms/popover/markdown.css',
    grouping: 'directory',
  },
  {
    name: 'domain',
    packageJsonPath: 'packages/domain/package.json',
    idPrefix: 'domain',
    importPrefix: '@daoyuan/domain',
    // Resource-reference parsing runs only in server validation and authoring mutations.
    runtimeKind: (key) => key.startsWith('./resource-references') ? 'server' : 'browser-safe',
    toId: capabilityDirectoryId('domain'),
    // Test fixtures are test-support entries, which only unit tests may import.
    skip: (key) => key.includes('/testing/'),
    grouping: 'directory',
  },
  {
    name: 'rules',
    packageJsonPath: 'packages/rules/package.json',
    idPrefix: 'rules',
    importPrefix: '@daoyuan/rules',
    // Submission rulesets analyze frozen snapshots on the server only.
    runtimeKind: (key) => key === './submission' || key.startsWith('./submission/') ? 'server' : 'browser-safe',
    toId: capabilityDirectoryId('rules'),
    grouping: 'directory',
  },
  {
    name: 'data',
    packageJsonPath: 'packages/data/package.json',
    idPrefix: 'data',
    importPrefix: '@daoyuan/data',
    runtimeKind: (key) => dataKinds[key] ?? 'browser-safe',
    // Test helpers are test-support entries, which only unit tests may import.
    skip: (key) => key.startsWith('./testing/'),
    grouping: 'file',
  },
  {
    name: 'card-data',
    packageJsonPath: 'packages/card-data/package.json',
    idPrefix: 'card-data',
    importPrefix: '@daoyuan/card-data',
    runtimeKind: (key) => cardDataKinds[key] ?? 'browser-safe',
    grouping: 'file',
  },
  {
    name: 'applause',
    packageJsonPath: 'packages/applause/package.json',
    idPrefix: 'applause',
    importPrefix: '@daoyuan/applause',
    runtimeKind: applauseKind,
    toId: capabilityDirectoryId('applause'),
    skip: (key) => applauseTestSupportKeys.has(key),
    grouping: 'directory',
  },
  {
    name: 'redis',
    packageJsonPath: 'packages/redis/package.json',
    idPrefix: 'redis',
    importPrefix: '@daoyuan/redis',
    // Provider clients are server capabilities; configuration parsing and Lua rendering are pure.
    runtimeKind: (key) => key === './server' ? 'server' : 'browser-safe',
    // The provider contract harness is a test-support entry.
    skip: (key) => key === './testing',
    grouping: 'file',
  },
  {
    name: 'previewer',
    packageJsonPath: 'packages/previewer/package.json',
    idPrefix: 'previewer',
    importPrefix: '@daoyuan/previewer',
    runtimeKind: previewerKind,
    toId: capabilityDirectoryId('previewer'),
    // The wasm-bindgen output lives outside src; its loader and URL form one entry.
    idMap: {
      './resolver-wasm': 'previewer.resolver-wasm',
      './resolver-wasm-url': 'previewer.resolver-wasm',
    },
    grouping: 'directory',
  },
  {
    name: 'publication',
    packageJsonPath: 'packages/publication/package.json',
    idPrefix: 'publication',
    importPrefix: '@daoyuan/publication',
    // The release lifecycle model is one browser-safe capability with several entry files.
    runtimeKind: 'browser-safe',
    toId: capabilityDirectoryId('publication'),
    grouping: 'directory',
  },
  {
    name: 'editor',
    packageJsonPath: 'packages/editor/package.json',
    idPrefix: 'editor',
    importPrefix: '@daoyuan/editor',
    // Reusable editor components are client code; the draft change model,
    // command contracts and localized local entry checks are browser-safe.
    runtimeKind: (key) => key.startsWith('./ui/components/') ? 'client' : 'browser-safe',
    toId: capabilityDirectoryId('editor'),
    grouping: 'directory',
  },
  {
    name: 'sharing',
    packageJsonPath: 'packages/sharing/package.json',
    idPrefix: 'sharing',
    importPrefix: '@daoyuan/sharing',
    runtimeKind: sharingKind,
    toId: capabilityDirectoryId('sharing'),
    grouping: 'directory',
  },
  {
    name: 'publishing',
    packageJsonPath: 'packages/publishing/package.json',
    idPrefix: 'publishing',
    importPrefix: '@daoyuan/publishing',
    // Markdown representations read Data indexes on the server; paths and
    // content negotiation also run in the request proxy.
    runtimeKind: (key) => key === './markdown' ? 'server' : 'browser-safe',
    grouping: 'file',
  },
  ...['tavern-runtime', 'terms-widget', 'character-creator'].map((name): ExportSource => ({
    name,
    packageJsonPath: `packages/${name}/package.json`,
    idPrefix: name,
    importPrefix: `@daoyuan/${name}`,
    runtimeKind: 'widget',
    grouping: 'package',
  })),
  {
    name: 'ui',
    packageJsonPath: 'packages/ui/package.json',
    idPrefix: 'ui',
    importPrefix: '@daoyuan/ui',
    runtimeKind: (key, target) => {
      if (key === './markdown' || key === './messages') return 'browser-safe';
      // The reflow entry exposes a React hook and belongs to the client runtime.
      if (key === './live-grid-reflow') return 'client';
      if (target.includes('/src/components/')) return 'client';
      if (target.endsWith('client.tsx') || target.endsWith('components.tsx')) return 'client';
      return 'browser-safe';
    },
    idMap: {
      './account-settings-dialog.css': 'ui.account-settings-dialog-styles',
      './dialog.css': 'ui.dialog-styles',
      './drawer.css': 'ui.drawer-styles',
      './legal-consent.css': 'ui.legal-consent-styles',
      './markdown.css': 'ui.markdown-styles',
      './mobile-shell.css': 'ui.mobile-shell-styles',
      './theme.css': 'ui.theme-styles',
      './toast.css': 'ui.toast-styles',
      './topbar.css': 'ui.topbar-styles',
      './live-grid-reflow.css': 'ui.live-grid-reflow-styles',
      './reveal.css': 'ui.reveal-styles',
      './app-entrance.css': 'ui.app-entrance-styles',
      './skeleton.css': 'ui.skeleton-styles',
      './segmented.css': 'ui.segmented-styles',
      './state-panel.css': 'ui.state-panel-styles',
      './diagnostics.css': 'ui.diagnostics-styles',
      './notice.css': 'ui.notice-styles',
      './section-head.css': 'ui.section-head-styles',
    },
    grouping: 'file',
  },
  {
    name: 'i18n',
    packageJsonPath: 'packages/i18n/package.json',
    idPrefix: 'i18n',
    importPrefix: '@daoyuan/i18n',
    runtimeKind: (key) => key === './react' ? 'client' : key === './middleware' ? 'server' : 'browser-safe',
    grouping: 'file',
  },
  {
    name: 'schema',
    packageJsonPath: 'packages/schema/package.json',
    idPrefix: 'schema',
    importPrefix: '@daoyuan/schema',
    runtimeKind: 'browser-safe',
    grouping: 'file',
  },
  {
    name: 'rule-engine',
    packageJsonPath: 'packages/rule-engine/package.json',
    idPrefix: 'rule-engine',
    importPrefix: '@daoyuan/rule-engine',
    runtimeKind: 'browser-safe',
    grouping: 'file',
  },
  {
    name: 'search',
    packageJsonPath: 'packages/search/package.json',
    idPrefix: 'search',
    importPrefix: '@daoyuan/search',
    runtimeKind: 'browser-safe',
    grouping: 'file',
  },
  {
    name: 'webmcp',
    packageJsonPath: 'packages/webmcp/package.json',
    idPrefix: 'webmcp',
    importPrefix: '@daoyuan/webmcp',
    runtimeKind: 'browser-safe',
    grouping: 'file',
  },
  {
    name: 'notifications',
    packageJsonPath: 'packages/notifications/package.json',
    idPrefix: 'notifications',
    importPrefix: '@daoyuan/notifications',
    runtimeKind: (key) => key.startsWith('./ui/') ? 'client' : 'browser-safe',
    grouping: 'directory',
  },
  {
    name: 'auth',
    packageJsonPath: 'packages/auth/package.json',
    idPrefix: 'shared-auth',
    importPrefix: '@daoyuan/auth',
    runtimeKind: (key) => {
      const subpath = key.slice(2);
      return subpath.startsWith('server/') || subpath.endsWith('/server') ? 'server' : 'browser-safe';
    },
    idMap: {
      './server/dpop-consumer': 'shared-auth.dpop-consumer-server',
      './server/principal': 'shared-auth.principal-server',
    },
    grouping: 'file',
  },
  {
    name: 'monitoring',
    packageJsonPath: 'packages/monitoring/package.json',
    idPrefix: 'monitoring',
    importPrefix: '@daoyuan/monitoring',
    runtimeKind: (key) => key === './sentry' || key === './sentry-error-data' || key === './redaction'
      || key === './browser-failure-channel' || key === './request-lifetime' ? 'browser-safe'
      : key.startsWith('./browser-sentry') || key === './error-reporting-preference' ? 'client' : 'server',
    // Test fakes are test-support entries, which only unit tests may import.
    skip: (key) => key.startsWith('./testing/'),
    grouping: 'file',
  },
  {
    name: 'cloudflare-waf',
    packageJsonPath: 'packages/cloudflare-waf/package.json',
    idPrefix: 'cloudflare-waf',
    importPrefix: '@daoyuan/cloudflare-waf',
    runtimeKind: 'build',
    grouping: 'file',
  },
  {
    name: 'cli',
    packageJsonPath: 'tooling/cli/package.json',
    idPrefix: 'cli',
    importPrefix: '@daoyuan/cli',
    runtimeKind: 'build',
    grouping: 'file',
  },
];

type ExportKey = { key: string; target: string };

function loadExports(source: ExportSource): ExportKey[] {
  const packageJson = JSON.parse(
    readFileSync(path.join(repoRoot, source.packageJsonPath), 'utf8'),
  ) as { exports?: unknown };
  if (typeof packageJson.exports !== 'object' || packageJson.exports === null) {
    throw new Error(`No exports map in ${source.packageJsonPath}; cannot derive boundary entries.`);
  }
  const packageDir = path.posix.dirname(source.packageJsonPath);
  const entries = Object.entries(packageJson.exports as Record<string, unknown>);
  const seen = new Set<string>();
  return entries
    .filter(([key]) => key.startsWith('./'))
    .filter(([key, target]) => !source.skip?.(key, target as string))
    .map(([key, target]): ExportKey => {
      if (typeof target !== 'string') {
        throw new Error(`Export ${source.packageJsonPath} ${key} is not a plain file target; cannot derive a boundary entry.`);
      }
      if (seen.has(key)) throw new Error(`Duplicate export key ${key} in ${source.packageJsonPath}.`);
      seen.add(key);
      return { key, target: path.posix.join(packageDir, target.replace(/^\.\//, '')) };
    });
}

function entryId(source: ExportSource, key: string, target: string): string {
  return source.idMap?.[key] ?? source.toId?.(key, target) ?? defaultToId(source.idPrefix)(key);
}

function isIndexTarget(target: string): boolean {
  return /^index\./.test(path.posix.basename(target));
}

function deriveFromSource(source: ExportSource): PublicEntryDefinition[] {
  const exports = loadExports(source);
  if (exports.length === 0) return [];

  if (source.grouping === 'package') {
    const [main, ...rest] = exports;
    return [{
      id: source.idPrefix,
      sourceRoot: path.posix.join(path.posix.dirname(source.packageJsonPath), 'src'),
      entryFile: main.target,
      importPath: `${source.importPrefix}/${main.key.slice(2)}`,
      ...(rest.length > 0 ? {
        additionalEntries: rest.map(({ key, target }) => ({
          entryFile: target,
          importPath: `${source.importPrefix}/${key.slice(2)}`,
        })),
      } : {}),
      runtimeKind: typeof source.runtimeKind === 'function'
        ? source.runtimeKind(main.key, main.target)
        : source.runtimeKind,
    }];
  }

  if (source.grouping === 'file') {
    return exports.map(({ key, target }) => ({
      id: entryId(source, key, target),
      sourceRoot: isIndexTarget(target) ? path.posix.dirname(target) : target,
      entryFile: target,
      importPath: `${source.importPrefix}/${key.slice(2)}`,
      runtimeKind: typeof source.runtimeKind === 'function' ? source.runtimeKind(key, target) : source.runtimeKind,
    }));
  }

  const byDir = new Map<string, ExportKey[]>();
  for (const entry of exports) {
    const dir = path.posix.dirname(entry.target);
    byDir.set(dir, [...(byDir.get(dir) ?? []), entry]);
  }

  const consumed = new Set<string>();
  const entries: PublicEntryDefinition[] = [];
  for (const [dir, members] of byDir) {
    const indexMain = members.find((member) => isIndexTarget(member.target));
    if (!indexMain) continue;
    const additional = members
      .filter((member) => member !== indexMain)
      .map(({ key, target }) => ({
        entryFile: target,
        importPath: `${source.importPrefix}/${key.slice(2)}`,
      }));
    for (const member of members) consumed.add(member.key);
    entries.push({
      id: entryId(source, indexMain.key, indexMain.target),
      sourceRoot: dir,
      entryFile: indexMain.target,
      importPath: `${source.importPrefix}/${indexMain.key.slice(2)}`,
      ...(additional.length > 0 ? { additionalEntries: additional } : {}),
      runtimeKind: typeof source.runtimeKind === 'function'
        ? source.runtimeKind(indexMain.key, indexMain.target)
        : source.runtimeKind,
    });
  }
  for (const [dir, members] of byDir) {
    const open = members.filter((member) => !consumed.has(member.key));
    if (open.length === 0) continue;
    // An explicitly mapped member names the group, whatever the export order.
    const main = open.find(({ key }) => source.idMap?.[key] !== undefined) ?? open[0];
    const sameDir = open.filter((member) => member !== main);
    const sameDirKeys = new Set(sameDir.map(({ key }) => key));
    const nested = exports.filter(
      (entry) =>
        !consumed.has(entry.key) &&
        !sameDirKeys.has(entry.key) &&
        entry.key !== main.key &&
        entry.target.startsWith(`${dir}/`),
    );
    const additional = [...sameDir, ...nested].map(({ key, target }) => ({
      entryFile: target,
      importPath: `${source.importPrefix}/${key.slice(2)}`,
    }));
    for (const member of [...open, ...nested]) consumed.add(member.key);
    entries.push({
      id: entryId(source, main.key, main.target),
      sourceRoot: dir,
      entryFile: main.target,
      importPath: `${source.importPrefix}/${main.key.slice(2)}`,
      ...(additional.length > 0 ? { additionalEntries: additional } : {}),
      runtimeKind: typeof source.runtimeKind === 'function'
        ? source.runtimeKind(main.key, main.target)
        : source.runtimeKind,
    });
  }
  return entries;
}

export function derivePackageEntries(): Record<string, PublicEntryDefinition[]> {
  const result: Record<string, PublicEntryDefinition[]> = {};
  for (const source of sources) {
    result[source.name] = deriveFromSource(source);
  }
  return result;
}
