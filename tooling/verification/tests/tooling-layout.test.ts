import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, posix, relative, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { readModuleFacts } from '@daoyuan/build-analysis/import-graph';
import { isTestPath } from '../module-boundaries/import-policy';

const root = resolve(import.meta.dirname, '../../..');

/** Kinds every App's tooling may hold besides its domain libraries; commands live in the CLI. */
const TOOLING_KINDS = ['build', 'testing'] as const;

/** A workspace's declaration of what the CLI's capabilities act on. */
const DECLARATION = 'daoyuan.config.ts';

/**
 * Tooling workspaces that declare for packages, which depend on neither the
 * manifest nor the CLI. Adding one is a layout decision, not a side effect.
 */
const PACKAGE_BINDINGS = ['tooling/data-operations'] as const;

/** The contract a declaration is written against. */
const MANIFEST = '@daoyuan/app-manifest/declaration';

/** Packages an App declaration may import: the manifest, and the reader of its Worker names from `wrangler.jsonc`. */
const DECLARATION_IMPORTS: ReadonlySet<string> = new Set([MANIFEST, '@daoyuan/workers-builds/wrangler-source']);

/** Each App's domain libraries. Adding one is a layout decision, not a side effect. */
const DOMAIN_LIBRARIES: Readonly<Record<string, readonly string[]>> = {
  'check-ip': [],
  'notification-worker': [],
  'og-worker': [],
  scripts: ['cdn', 'env', 'release', 'tavern'],
  wiki: ['applause', 'cloudflare', 'firewall', 'runtime'],
  workshop: [
    'agent-sdk', 'authoring',
    'database', 'deployment', 'environment', 'firewall', 'identity', 'maintenance', 'script-review', 'storage',
    'wiki',
  ],
};

/** Development tools that serve test fixtures for manual review. */
const FIXTURE_VIEWERS = new Set(['tooling/dev/error-pages-preview.ts']);

const SOURCE = /\.(?:[cm]?[jt]sx?|vue)$/u;

/** Package script tokens that name a source file to run. */
const SCRIPT_SOURCE = /\.(?:[cm]?[jt]sx?)$/u;

/** Generated, installed and build output directories hold no authored imports. */
const SKIPPED = new Set(['node_modules', 'dist', 'generated', 'coverage']);

function sourceFiles(directory: string): string[] {
  if (!existsSync(join(root, directory))) return [];
  return readdirSync(join(root, directory), { withFileTypes: true }).flatMap((entry) => {
    const path = posix.join(directory, entry.name);
    if (entry.isDirectory()) return SKIPPED.has(entry.name) || entry.name.startsWith('.') ? [] : sourceFiles(path);
    return entry.isFile() && SOURCE.test(entry.name) ? [path] : [];
  });
}

function appsWithTooling(): string[] {
  return readdirSync(join(root, 'apps')).filter((app) => existsSync(join(root, 'apps', app, 'tooling'))).sort();
}

/** Workspaces: every directory holding a package.json under apps, packages and tooling. */
function workspaces(): string[] {
  return ['apps', 'packages', 'tooling'].flatMap((parent) => readdirSync(join(root, parent), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(root, parent, entry.name, 'package.json')))
    .map((entry) => `${parent}/${entry.name}`));
}

const factsByFile = new Map<string, ReturnType<typeof readModuleFacts>>();

function moduleFacts(file: string) {
  let facts = factsByFile.get(file);
  if (!facts) {
    facts = readModuleFacts(join(root, file));
    factsByFile.set(file, facts);
  }
  return facts;
}

/** Every import specifier, resolved to a repository path when it is relative or a tooling alias. */
function importsOf(file: string): readonly Readonly<{ specifier: string; target: string | null }>[] {
  const app = file.match(/^apps\/([^/]+)\//u)?.[1];
  return moduleFacts(file).references.map(({ specifier }) => {
    if (specifier.startsWith('.')) return { specifier, target: relative(root, resolve(root, dirname(file), specifier)) };
    if (app && specifier.startsWith('@/tooling/')) {
      return { specifier, target: `apps/${app}/tooling/${specifier.slice('@/tooling/'.length)}` };
    }
    return { specifier, target: null };
  });
}

function violations(files: readonly string[], verdict: (file: string, specifier: string, target: string | null) => boolean) {
  return files.flatMap((file) => importsOf(file)
    .filter(({ specifier, target }) => !verdict(file, specifier, target))
    .map(({ specifier }) => `${file} -> ${specifier}`));
}

describe('App tooling layout', () => {
  it('pins every App to build, testing and its registered domain libraries', () => {
    expect(appsWithTooling()).toEqual(Object.keys(DOMAIN_LIBRARIES).sort());
    for (const app of appsWithTooling()) {
      const entries = readdirSync(join(root, 'apps', app, 'tooling'));
      const looseFiles = entries.filter((entry) => !statSync(join(root, 'apps', app, 'tooling', entry)).isDirectory());
      expect(looseFiles, `apps/${app}/tooling`).toEqual([]);
      const kinds = new Set<string>(TOOLING_KINDS);
      expect(entries.filter((entry) => !kinds.has(entry)).sort(), `apps/${app}/tooling`)
        .toEqual([...DOMAIN_LIBRARIES[app]!].sort());
    }
  });

  it('keeps entrypoints out of domain libraries', () => {
    const entrypoints = appsWithTooling().flatMap((app) => DOMAIN_LIBRARIES[app]!.flatMap((domain) => (
      sourceFiles(`apps/${app}/tooling/${domain}`)
        .filter((file) => !isTestPath(file))
        .filter((file) => moduleFacts(file).readsProcessArgv)
    )));
    expect(entrypoints).toEqual([]);
  });

  it('runs no package script from a domain library', () => {
    const libraries = appsWithTooling().flatMap((app) => DOMAIN_LIBRARIES[app]!.map((domain) => `apps/${app}/tooling/${domain}/`));
    const manifests = ['', 'e2e', ...workspaces()].filter((directory) => existsSync(join(root, directory, 'package.json')));
    const scriptSources = manifests.flatMap((directory) => {
      const { scripts = {} } = JSON.parse(readFileSync(join(root, directory, 'package.json'), 'utf8')) as {
        scripts?: Record<string, string>;
      };
      return Object.values(scripts).flatMap((script) => script.split(/\s+/u)
        .filter((token) => SCRIPT_SOURCE.test(token))
        .map((token) => relative(root, resolve(root, directory, token))));
    });
    expect(scriptSources.filter((file) => libraries.some((library) => file.startsWith(library)))).toEqual([]);
  });
});

describe('Capabilities', () => {
  it('keeps command adapters out of every workspace', () => {
    expect(workspaces().flatMap((workspace) => ['tooling/ops', 'src/ops']
      .map((directory) => `${workspace}/${directory}`)
      .filter((directory) => existsSync(join(root, directory))))).toEqual([]);
  });

  it('gives every App one declaration that imports only the App manifest, the Wrangler reader and its own tooling', () => {
    const apps = readdirSync(join(root, 'apps')).filter((app) => existsSync(join(root, 'apps', app, 'package.json'))).sort();
    expect(apps.filter((app) => !existsSync(join(root, 'apps', app, DECLARATION)))).toEqual([]);
    const declarations = apps.map((app) => `apps/${app}/${DECLARATION}`);
    expect(violations(declarations, (file, specifier, target) => (
      target !== null ? target.startsWith(`${dirname(file)}/tooling/`) : DECLARATION_IMPORTS.has(specifier)
    ))).toEqual([]);
  });

  it('keeps declarations out of packages', () => {
    expect(workspaces().filter((workspace) => workspace.startsWith('packages/'))
      .filter((workspace) => existsSync(join(root, workspace, DECLARATION)))).toEqual([]);
  });

  it('limits the declarations of package bindings to the App manifest and their own sources', () => {
    const declaring = workspaces().filter((workspace) => workspace.startsWith('tooling/'))
      .filter((workspace) => existsSync(join(root, workspace, DECLARATION)));
    expect(declaring.sort()).toEqual([...PACKAGE_BINDINGS]);
    expect(violations(declaring.map((workspace) => `${workspace}/${DECLARATION}`), (file, specifier, target) => (
      target !== null ? target.startsWith(`${dirname(file)}/src/`) : specifier === MANIFEST
    ))).toEqual([]);
  });

  it('lets only tests import a declaration; the CLI loads them by path', () => {
    const files = [...sourceFiles('apps'), ...sourceFiles('packages'), ...sourceFiles('tooling'), ...sourceFiles('e2e')];
    expect(violations(files.filter((file) => !isTestPath(file)), (_file, _specifier, target) => (
      !target || !target.endsWith(`/${DECLARATION.replace(/\.ts$/u, '')}`)
    ))).toEqual([]);
  }, 120_000);
});

describe('Tooling imports', () => {
  const appTooling = appsWithTooling().flatMap((app) => sourceFiles(`apps/${app}/tooling`));
  const consumers = [
    ...appsWithTooling().flatMap((app) => [
      ...sourceFiles(`apps/${app}/src`),
      ...sourceFiles(`apps/${app}/e2e`),
      ...readdirSync(join(root, 'apps', app)).filter((file) => SOURCE.test(file)).map((file) => `apps/${app}/${file}`),
    ]),
    ...appTooling,
    ...sourceFiles('tooling'),
    ...sourceFiles('e2e'),
  ];

  it('keeps test infrastructure out of non-test code', () => {
    expect(violations(consumers.filter((file) => !isTestPath(file) && !FIXTURE_VIEWERS.has(file)), (_file, _specifier, target) => (
      !target || !/^apps\/[^/]+\/tooling\/testing\//u.test(target)
    ))).toEqual([]);
  });

  it('keeps every other workspace out of the CLI', () => {
    const others = [...sourceFiles('apps'), ...sourceFiles('packages'), ...sourceFiles('tooling'), ...sourceFiles('e2e')]
      .filter((file) => !file.startsWith('tooling/daoyuan-ops-cli/') && !isTestPath(file));
    expect(violations(others, (_file, specifier, target) => (
      target !== null
        ? !target.startsWith('tooling/daoyuan-ops-cli/')
        : specifier !== '@daoyuan/ops-cli' && !specifier.startsWith('@daoyuan/ops-cli/')
    ))).toEqual([]);
  }, 120_000);

  it('keeps Apps out of the CLI', () => {
    const appPackages = new Set(appsWithTooling().map((app) => (
      JSON.parse(readFileSync(join(root, 'apps', app, 'package.json'), 'utf8')) as { name: string }
    ).name));
    const cli = sourceFiles('tooling/daoyuan-ops-cli/src').filter((file) => !isTestPath(file));
    expect(violations(cli, (_file, specifier, target) => (
      target !== null
        ? target.startsWith('tooling/daoyuan-ops-cli/src/')
        : ![...appPackages].some((name) => specifier === name || specifier.startsWith(`${name}/`))
    ))).toEqual([]);
  });
});
