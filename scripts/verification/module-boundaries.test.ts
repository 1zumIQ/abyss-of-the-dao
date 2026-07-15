import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ModuleBoundaryConfig } from './module-boundaries/config';
import { moduleBoundaryConfig } from './module-boundaries/config';
import { buildImportGraph } from './module-boundaries/graph';
import { evaluateModuleBoundaries } from './module-boundaries/rules';

const emptyConfig: ModuleBoundaryConfig = {
  strictSourceRoots: ['src/modules', 'src/platform', 'src/shared', 'src/generated'],
  publicEntries: [],
  privateAreas: [],
  allowedEntryEdges: [],
  ratchetExceptions: [],
};

describe('module boundary verification', () => {
  it('has retired the route-import migration debt after Milestone 3', () => {
    expect(moduleBoundaryConfig.ratchetExceptions).toEqual([]);
  });

  it('registers the Milestone 3 entries and private ownership areas by runtime', () => {
    const entries = Object.fromEntries(moduleBoundaryConfig.publicEntries.map((entry) => [
      entry.id,
      entry.runtimeKind,
    ]));
    expect(entries).toMatchObject({
      'platform.http': 'browser-safe',
      'platform.http.server': 'server',
      'platform.redis': 'browser-safe',
      'platform.redis.server': 'server',
      'auth.config': 'browser-safe',
      'auth.contracts': 'browser-safe',
      'auth.client': 'client',
      'auth.ui': 'client',
      'auth.session.server': 'server',
      'auth.discord-oauth.server': 'server',
      'auth.embed-session.server': 'server',
      'auth.server': 'server',
      'auth.server.principal': 'server',
      'catalog.applause.domain': 'browser-safe',
      'catalog.applause.application': 'browser-safe',
      'catalog.applause.protocol': 'browser-safe',
      'catalog.applause.client': 'client',
      'catalog.applause.ui': 'client',
      'catalog.applause.embed': 'client',
      'catalog.applause.server': 'server',
      'catalog.applause.build': 'build',
      'catalog.sharing.domain': 'browser-safe',
      'catalog.sharing.client': 'client',
      'catalog.sharing.ui': 'client',
      'catalog.sharing.server': 'server',
      'catalog.sharing.modal-opening': 'client',
      'catalog.preferences.domain': 'browser-safe',
      'catalog.preferences.migration': 'browser-safe',
      'catalog.preferences.client': 'client',
      'catalog.preferences.ui': 'client',
      'catalog.gallery.server': 'server',
      'catalog.gallery.contracts': 'browser-safe',
      'catalog.gallery.client': 'client',
      'catalog.gallery.ui': 'client',
      'catalog.gallery.modal-opening': 'client',
      'catalog.character-detail.server': 'server',
      'catalog.character-detail.ui': 'client',
      'catalog.modal.contracts': 'browser-safe',
      'catalog.modal.routes': 'browser-safe',
      'catalog.modal.client': 'client',
      'catalog.modal.loading': 'client',
      'catalog.modal.embed.protocol': 'browser-safe',
      'catalog.modal.embed.routes': 'browser-safe',
      'catalog.modal.embed.client': 'client',
      'catalog.modal.server': 'server',
      'catalog.modal.ui': 'client',
      'catalog.changelog.server': 'server',
      'catalog.changelog.client': 'client',
      'catalog.changelog.ui': 'client',
      'catalog.changelog.modal-opening': 'client',
      'catalog.publishing.server': 'server',
      'catalog.terms.popover.markdown': 'client',
      'shared.ui': 'client',
    });

    const privateAreas = Object.fromEntries(moduleBoundaryConfig.privateAreas.map((area) => [
      area.id,
      area.runtimeKind,
    ]));
    expect(privateAreas).toMatchObject({
      'data.catalog.applause': 'browser-safe',
      'catalog.applause.server.redis.scripts': 'browser-safe',
      'catalog.changelog.internal': 'browser-safe',
      'catalog.publishing.assets': 'browser-safe',
    });

    const edges = new Set(moduleBoundaryConfig.allowedEntryEdges.map(({ from, to }) => (
      `${from} -> ${to}`
    )));
    expect([...edges]).toEqual(expect.arrayContaining([
      'auth.session.server -> auth.config',
      'auth.server -> auth.session.server',
      'catalog.applause.domain -> data.catalog.applause',
      'catalog.applause.build -> catalog.applause.server.redis.scripts',
      'catalog.applause.server -> auth.server.principal',
      'catalog.applause.server -> platform.redis.server',
      'catalog.sharing.server -> platform.redis.server',
      'catalog.modal.ui -> catalog.sharing.ui',
      'catalog.sharing.modal-opening -> catalog.modal.client',
      'catalog.gallery.modal-opening -> catalog.modal.client',
      'catalog.changelog.modal-opening -> catalog.modal.client',
      'catalog.publishing.server -> catalog.sharing.server',
    ]));
    expect([...edges].filter((edge) => edge.startsWith('auth.') && edge.includes('catalog.')))
      .toEqual([]);
  });

  it('treats a top-level use-server module as a legal client graph stop', () => {
    usingProject({
      'src/client.ts': "'use client';\nimport { save } from './action';\nvoid save;\n",
      'src/action.ts': "'use server';\nimport { readFile } from 'node:fs/promises';\nexport async function save() { return readFile('x'); }\n",
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(buildGraph(projectRoot), emptyConfig);
      expect(report.issues).toEqual([]);
    });
  });

  it('detects transitive client poisoning and file cycles', () => {
    usingProject({
      'src/client.ts': "'use client';\nimport { secret } from './secret';\nvoid secret;\n",
      'src/secret.ts': "import 'server-only';\nexport { value as secret } from './value';\n",
      'src/value.ts': "import './secret';\nexport const value = 1;\n",
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(buildGraph(projectRoot), emptyConfig);
      expect(report.issues.map((issue) => issue.rule)).toEqual(expect.arrayContaining([
        'client-runtime-poisoning',
        'file-cycle',
      ]));
    });
  });

  it('accepts an exact route ratchet and rejects both additions and stale entries', () => {
    const ratchetConfig: ModuleBoundaryConfig = {
      ...emptyConfig,
      ratchetExceptions: [{
        rule: 'route-inbound-import',
        from: 'src/app/consumer.ts',
        to: 'src/app/catalog/page.ts',
        removeByPhase: 6,
        reason: 'Temporary route implementation reuse.',
      }],
    };
    usingProject({
      'src/app/catalog/page.ts': 'export default function Page() {}\n',
      'src/app/consumer.ts': "import Page from './catalog/page';\nvoid Page;\n",
    }, (projectRoot) => {
      const accepted = evaluateModuleBoundaries(buildGraph(projectRoot), ratchetConfig);
      expect(accepted.issues).toEqual([]);
      expect(accepted.ratchetedViolationCount).toBe(1);

      writeProjectFile(projectRoot, 'src/app/other/page.ts', 'export default function Other() {}\n');
      writeProjectFile(projectRoot, 'src/app/new-consumer.ts', "import Other from './other/page';\nvoid Other;\n");
      const addition = evaluateModuleBoundaries(buildGraph(projectRoot), ratchetConfig);
      expect(addition.issues.some((issue) => (
        issue.rule === 'route-inbound-import' && issue.from === 'src/app/new-consumer.ts'
      ))).toBe(true);

      writeProjectFile(projectRoot, 'src/app/consumer.ts', 'export const consumer = true;\n');
      const stale = evaluateModuleBoundaries(buildGraph(projectRoot), ratchetConfig);
      expect(stale.issues.some((issue) => issue.rule === 'stale-ratchet-exception')).toBe(true);
    });
  });

  it('requires exact public entries and registered edges in strict roots', () => {
    const strictConfig: ModuleBoundaryConfig = {
      ...emptyConfig,
      publicEntries: [
        {
          id: 'catalog.a',
          sourceRoot: 'src/modules/catalog/a',
          entryFile: 'src/modules/catalog/a/index.ts',
          importPath: '@/modules/catalog/a',
          runtimeKind: 'browser-safe',
        },
        {
          id: 'catalog.b',
          sourceRoot: 'src/modules/catalog/b',
          entryFile: 'src/modules/catalog/b/index.ts',
          importPath: '@/modules/catalog/b',
          runtimeKind: 'browser-safe',
        },
      ],
      allowedEntryEdges: [{ from: 'catalog.a', to: 'catalog.b' }],
    };
    usingProject({
      'src/modules/catalog/a/index.ts': "import { value } from '@/modules/catalog/b/internal';\nexport { value };\n",
      'src/modules/catalog/b/index.ts': "export { value } from './internal';\n",
      'src/modules/catalog/b/internal.ts': 'export const value = 1;\n',
    }, (projectRoot) => {
      const deepImport = evaluateModuleBoundaries(buildGraph(projectRoot), strictConfig);
      expect(deepImport.issues.some((issue) => issue.rule === 'deep-import')).toBe(true);

      writeProjectFile(
        projectRoot,
        'src/modules/catalog/a/index.ts',
        "import { value } from '@/modules/catalog/b';\nexport { value };\n",
      );
      const disallowedEdge = evaluateModuleBoundaries(buildGraph(projectRoot), {
        ...strictConfig,
        allowedEntryEdges: [],
      });
      expect(disallowedEdge.issues.some((issue) => issue.rule === 'disallowed-entry-edge')).toBe(true);

      const publicEntry = evaluateModuleBoundaries(buildGraph(projectRoot), strictConfig);
      expect(publicEntry.issues).toEqual([]);
    });
  });

  it('requires strict resource files to have an explicit owner', () => {
    usingProject({
      'src/anchor.ts': 'export const anchor = true;\n',
      'src/generated/catalog/record.json': '{"id":1}\n',
      'src/shared/theme.css': ':root { color-scheme: dark; }\n',
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(buildGraph(projectRoot), emptyConfig);
      expect(report.issues).toEqual(expect.arrayContaining([
        expect.objectContaining({
          rule: 'unregistered-strict-source',
          from: 'src/generated/catalog/record.json',
        }),
        expect.objectContaining({
          rule: 'unregistered-strict-source',
          from: 'src/shared/theme.css',
        }),
      ]));
      expect(report.issues).toHaveLength(2);
    });
  });

  it('enforces runtime compatibility for legacy and registered build consumers', () => {
    const runtimeConfig: ModuleBoundaryConfig = {
      ...emptyConfig,
      publicEntries: [
        {
          id: 'catalog.server',
          sourceRoot: 'src/modules/catalog/server',
          entryFile: 'src/modules/catalog/server/index.ts',
          importPath: '@/modules/catalog/server',
          runtimeKind: 'server',
        },
        {
          id: 'catalog.ui',
          sourceRoot: 'src/modules/catalog/ui',
          entryFile: 'src/modules/catalog/ui/index.ts',
          importPath: '@/modules/catalog/ui',
          runtimeKind: 'client',
        },
        {
          id: 'catalog.build',
          sourceRoot: 'src/modules/catalog/build',
          entryFile: 'src/modules/catalog/build/index.ts',
          importPath: '@/modules/catalog/build',
          runtimeKind: 'build',
        },
        {
          id: 'catalog.browser',
          sourceRoot: 'src/modules/catalog/browser',
          entryFile: 'src/modules/catalog/browser/index.ts',
          importPath: '@/modules/catalog/browser',
          runtimeKind: 'browser-safe',
        },
        {
          id: 'catalog.widget',
          sourceRoot: 'src/modules/catalog/widget',
          entryFile: 'src/modules/catalog/widget/index.ts',
          importPath: '@/modules/catalog/widget',
          runtimeKind: 'widget',
        },
      ],
      allowedEntryEdges: [
        { from: 'catalog.build', to: 'catalog.ui' },
        { from: 'catalog.browser', to: 'catalog.ui' },
        { from: 'catalog.widget', to: 'catalog.server' },
      ],
    };
    usingProject({
      'src/modules/catalog/server/index.ts': "import 'server-only';\nexport type Secret = string;\n",
      'src/modules/catalog/ui/index.ts': "'use client';\nexport const View = 'view';\n",
      'src/modules/catalog/build/index.ts': "import { View } from '@/modules/catalog/ui';\nvoid View;\n",
      'src/modules/catalog/browser/index.ts': "import { View } from '@/modules/catalog/ui';\nvoid View;\n",
      'src/modules/catalog/widget/index.ts': "import type { Secret } from '@/modules/catalog/server';\nexport type WidgetSecret = Secret;\n",
      'src/legacy-client.ts': "'use client';\nimport type { Secret } from '@/modules/catalog/server';\nexport type ClientSecret = Secret;\n",
      'scripts/generate.ts': "import { View } from '@/modules/catalog/ui';\nvoid View;\n",
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(buildGraph(projectRoot, ['src', 'scripts']), runtimeConfig);
      expect(report.issues).toEqual(expect.arrayContaining([
        expect.objectContaining({
          rule: 'runtime-boundary',
          from: 'src/legacy-client.ts',
          to: 'src/modules/catalog/server/index.ts',
        }),
        expect.objectContaining({
          rule: 'runtime-boundary',
          from: 'src/modules/catalog/build/index.ts',
          to: 'src/modules/catalog/ui/index.ts',
        }),
        expect.objectContaining({
          rule: 'runtime-boundary',
          from: 'scripts/generate.ts',
          to: 'src/modules/catalog/ui/index.ts',
        }),
        expect.objectContaining({
          rule: 'runtime-boundary',
          from: 'src/modules/catalog/browser/index.ts',
          to: 'src/modules/catalog/ui/index.ts',
        }),
        expect.objectContaining({
          rule: 'runtime-boundary',
          from: 'src/modules/catalog/widget/index.ts',
          to: 'src/modules/catalog/server/index.ts',
        }),
      ]));
    });
  });
});

function buildGraph(projectRoot: string, sourceRoots: readonly string[] = ['src']) {
  return buildImportGraph({ projectRoot, tsconfigPath: 'tsconfig.json', sourceRoots });
}

function usingProject(
  files: Record<string, string>,
  assertion: (projectRoot: string) => void,
): void {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-boundaries-'));
  try {
    writeProjectFile(projectRoot, 'tsconfig.json', `${JSON.stringify({
      compilerOptions: {
        allowJs: true,
        baseUrl: '.',
        module: 'ESNext',
        moduleResolution: 'Bundler',
        paths: { '@/*': ['src/*'] },
        resolveJsonModule: true,
      },
      include: ['src'],
    }, null, 2)}\n`);
    for (const [file, contents] of Object.entries(files)) {
      writeProjectFile(projectRoot, file, contents);
    }
    assertion(projectRoot);
  } finally {
    fs.rmSync(projectRoot, { recursive: true, force: true });
  }
}

function writeProjectFile(projectRoot: string, file: string, contents: string): void {
  const target = path.join(projectRoot, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, contents);
}
