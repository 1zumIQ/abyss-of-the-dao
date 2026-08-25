import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ModuleBoundaryConfig } from '@daoyuan/verification/module-boundaries/config';
import { buildImportGraph } from '@daoyuan/verification/module-boundaries/graph';
import { evaluateModuleBoundaries } from '@daoyuan/verification/module-boundaries/rules';

const emptyConfig: ModuleBoundaryConfig = {
  srcTopLevelRoots: ['src/app', 'src/modules', 'src/platform', 'src/shared', 'src/generated'],
  strictSourceRoots: ['src/modules', 'src/platform', 'src/shared', 'src/generated'],
  retiredSourceRoots: [],
  publicEntries: [],
  privateAreas: [],
  testSupportEntries: [],
  allowedEntryEdges: [],
  allowedEntryFamilies: [],
};

describe('module boundary verification', () => {
  it('treats a top-level use-server module as a legal client graph stop', () => {
    usingProject({
      'src/app/client.ts': "'use client';\nimport { save } from './action';\nvoid save;\n",
      'src/app/action.ts': "'use server';\nimport { readFile } from 'node:fs/promises';\nexport async function save() { return readFile('x'); }\n",
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(buildGraph(projectRoot), emptyConfig);
      expect(report.issues).toEqual([]);
    });
  });

  it('detects transitive client poisoning and file cycles', () => {
    usingProject({
      'src/app/client.ts': "'use client';\nimport { secret } from './secret';\nvoid secret;\n",
      'src/app/secret.ts': "import 'server-only';\nexport { value as secret } from './value';\n",
      'src/app/value.ts': "import './secret';\nexport const value = 1;\n",
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(buildGraph(projectRoot), emptyConfig);
      expect(report.issues.map((issue) => issue.rule)).toEqual(expect.arrayContaining([
        'client-runtime-poisoning',
        'file-cycle',
      ]));
    });
  });

  it('detects runtime cycles between immediate business modules', () => {
    const moduleCycleConfig: ModuleBoundaryConfig = {
      ...emptyConfig,
      acyclicModuleRoots: ['src/modules'],
    };
    usingProject({
      'src/modules/authoring/index.ts':
        "import { review } from '../review';\nexport const authoring = review;\n",
      'src/modules/review/index.ts':
        "import { authoring } from '../authoring';\nexport const review = authoring;\n",
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(
        buildGraph(projectRoot),
        moduleCycleConfig,
      );
      expect(report.issues).toEqual(expect.arrayContaining([
        expect.objectContaining({
          rule: 'module-cycle',
          from: 'src/modules/authoring',
          to: 'src/modules/review',
          message:
            'Runtime module strongly connected component: authoring, review.',
        }),
      ]));
    });
  });

  it('does not treat type-only module back edges as runtime cycles', () => {
    const moduleCycleConfig: ModuleBoundaryConfig = {
      ...emptyConfig,
      acyclicModuleRoots: ['src/modules'],
    };
    usingProject({
      'src/modules/authoring/index.ts':
        "import { review } from '../review';\nexport const authoring = review;\nexport type Authoring = string;\n",
      'src/modules/review/index.ts':
        "import type { Authoring } from '../authoring';\nexport const review: Authoring = 'ready';\n",
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(
        buildGraph(projectRoot),
        moduleCycleConfig,
      );
      expect(report.issues.some(({ rule }) => rule === 'module-cycle')).toBe(false);
    });
  });

  it('rejects an acyclic module root that does not own production sources', () => {
    usingProject({
      'src/modules/authoring/index.ts': 'export const authoring = true;\n',
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(
        buildGraph(projectRoot),
        {
          ...emptyConfig,
          acyclicModuleRoots: ['src/missing-modules'],
        },
      );
      expect(report.issues).toContainEqual({
        rule: 'invalid-boundary-config',
        message: 'Unknown acyclic module root src/missing-modules.',
      });
    });
  });

  it.each([
    'layout',
    'page',
    'loading',
    'not-found',
    'error',
    'global-error',
    'route',
    'template',
    'default',
  ])(
    'rejects imports of the %s route convention',
    (routeConvention) => {
      usingProject({
        [`src/app/catalog/${routeConvention}.ts`]: 'export default function Convention() {}\n',
        'src/app/consumer.ts': `import Convention from './catalog/${routeConvention}';\nvoid Convention;\n`,
      }, (projectRoot) => {
        const report = evaluateModuleBoundaries(buildGraph(projectRoot), emptyConfig);
        expect(report.issues).toEqual(expect.arrayContaining([
          expect.objectContaining({
            rule: 'route-inbound-import',
            from: 'src/app/consumer.ts',
            to: `src/app/catalog/${routeConvention}.ts`,
          }),
        ]));
      });
    },
  );

  it('enforces App Router conventions and app-local ownership across zones', () => {
    usingProject({
      'apps/wiki/src/app/catalog/page.ts': 'export default function Page() { return null; }\n',
      'apps/wiki/src/app/local.ts': 'export const local = true;\n',
      'apps/wiki/src/app/consumer.ts': [
        "import Page from './catalog/page';",
        "import { local } from './local';",
        "import { workshopPrivate } from '../../../workshop/src/app/private';",
        'void Page;',
        'void local;',
        'void workshopPrivate;',
        '',
      ].join('\n'),
      'apps/workshop/src/app/private.ts': 'export const workshopPrivate = true;\n',
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(buildGraph(projectRoot, [
        'apps/wiki/src',
        'apps/workshop/src',
      ]), emptyConfig);
      expect(report.issues).toEqual(expect.arrayContaining([
        expect.objectContaining({
          rule: 'route-inbound-import',
          from: 'apps/wiki/src/app/consumer.ts',
          to: 'apps/wiki/src/app/catalog/page.ts',
        }),
        expect.objectContaining({
          rule: 'owned-source-imports-unowned',
          from: 'apps/wiki/src/app/consumer.ts',
          to: 'apps/workshop/src/app/private.ts',
        }),
      ]));
      expect(report.issues).toHaveLength(2);
    });
  });

  it('rejects files under retired source roots', () => {
    usingProject({
      'src/components/RetiredCard.tsx': 'export function RetiredCard() { return null; }\n',
      'src/components/static-images.d.ts': "declare module '*.retired';\n",
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(buildGraph(projectRoot), {
        ...emptyConfig,
        retiredSourceRoots: ['src/components'],
      });
      expect(report.issues).toEqual(expect.arrayContaining([
        expect.objectContaining({
          rule: 'retired-source-root',
          from: 'src/components/RetiredCard.tsx',
        }),
        expect.objectContaining({
          rule: 'retired-source-root',
          from: 'src/components/static-images.d.ts',
        }),
      ]));
      expect(report.issues).toHaveLength(2);
    });
  });

  it('rejects unowned top-level src files and directories', () => {
    usingProject({
      'src/services/catalog.ts': 'export const catalog = true;\n',
      'src/legacy.ts': 'export const legacy = true;\n',
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(buildGraph(projectRoot), emptyConfig);
      expect(report.issues).toEqual(expect.arrayContaining([
        expect.objectContaining({ rule: 'unowned-src-root', from: 'src/services' }),
        expect.objectContaining({ rule: 'unowned-src-root', from: 'src/legacy.ts' }),
      ]));
    });
  });

  it('ignores hidden files and empty directories left by a source migration', () => {
    usingProject({
      'src/app/page.ts': 'export const page = true;\n',
      'src/.DS_Store': 'local metadata\n',
      'src/legacy/.DS_Store': 'local metadata\n',
    }, (projectRoot) => {
      fs.mkdirSync(path.join(projectRoot, 'src/empty/nested'), { recursive: true });
      const report = evaluateModuleBoundaries(buildGraph(projectRoot), emptyConfig);
      expect(report.issues).toEqual([]);
    });
  });

  it('allows app-local composition and public entries but rejects app imports of unowned targets', () => {
    const appConfig: ModuleBoundaryConfig = {
      ...emptyConfig,
      srcTopLevelRoots: [...emptyConfig.srcTopLevelRoots, 'src/services'],
      publicEntries: [{
        id: 'catalog.public',
        sourceRoot: 'src/modules/catalog/public',
        entryFile: 'src/modules/catalog/public/index.ts',
        importPath: '@/modules/catalog/public',
        runtimeKind: 'browser-safe',
      }],
    };
    usingProject({
      'src/app/composition.ts': "import { local } from './local';\nimport { value } from '@/modules/catalog/public';\nexport const composed = local + value;\n",
      'src/app/local.ts': 'export const local = 1;\n',
      'src/modules/catalog/public/index.ts': 'export const value = 2;\n',
      'src/services/private.ts': 'export const privateValue = 3;\n',
    }, (projectRoot) => {
      expect(evaluateModuleBoundaries(buildGraph(projectRoot), appConfig).issues).toEqual([]);

      writeProjectFile(
        projectRoot,
        'src/app/composition.ts',
        "import { privateValue } from '../services/private';\nexport const composed = privateValue;\n",
      );
      expect(evaluateModuleBoundaries(buildGraph(projectRoot), appConfig).issues).toEqual([
        expect.objectContaining({
          rule: 'owned-source-imports-unowned',
          from: 'src/app/composition.ts',
          to: 'src/services/private.ts',
        }),
      ]);
    });
  });

  it('resolves package imports to runtime targets and keeps them visible to boundary rules', () => {
    const packageImportConfig: ModuleBoundaryConfig = {
      ...emptyConfig,
      publicEntries: [
        {
          id: 'catalog.consumer',
          sourceRoot: 'src/modules/catalog/consumer',
          entryFile: 'src/modules/catalog/consumer/index.ts',
          importPath: '@/modules/catalog/consumer',
          runtimeKind: 'browser-safe',
        },
        {
          id: 'catalog.publishing.config',
          sourceRoot: 'src/modules/catalog/publishing/config',
          entryFile: 'src/modules/catalog/publishing/config/agent-friendly.mjs',
          importPath: '#publishing/agent-friendly',
          runtimeKind: 'browser-safe',
        },
      ],
    };
    usingProject({
      'package.json': `${JSON.stringify({
        type: 'module',
        imports: {
          '#publishing/agent-friendly': './src/modules/catalog/publishing/config/agent-friendly.mjs',
        },
      }, null, 2)}\n`,
      'src/modules/catalog/consumer/index.ts': "import { enabled } from '#publishing/agent-friendly';\nexport { enabled };\n",
      'src/modules/catalog/publishing/config/agent-friendly.mjs': 'export const enabled = true;\n',
      'src/modules/catalog/publishing/config/agent-friendly.d.mts': 'export const enabled: true;\n',
    }, (projectRoot) => {
      const graph = buildGraph(projectRoot);
      const consumer = graph.nodes.get(path.join(
        projectRoot,
        'src/modules/catalog/consumer/index.ts',
      ));
      expect(consumer?.imports).toEqual(expect.arrayContaining([
        expect.objectContaining({
          specifier: '#publishing/agent-friendly',
          to: path.join(
            projectRoot,
            'src/modules/catalog/publishing/config/agent-friendly.mjs',
          ),
        }),
      ]));
      expect(evaluateModuleBoundaries(graph, packageImportConfig).issues).toEqual([
        expect.objectContaining({
          rule: 'disallowed-entry-edge',
          from: 'src/modules/catalog/consumer/index.ts',
          to: 'src/modules/catalog/publishing/config/agent-friendly.mjs',
        }),
      ]);
    });
  });

  it('preserves resource query resolution', () => {
    usingProject({
      'src/app/consumer.ts': "import icon from './icon.png?inline';\nvoid icon;\n",
      'src/app/icon.png': 'fixture',
    }, (projectRoot) => {
      const graph = buildGraph(projectRoot);
      const consumer = graph.nodes.get(path.join(projectRoot, 'src/app/consumer.ts'));
      expect(consumer?.imports[0]).toEqual(expect.objectContaining({
        specifier: './icon.png?inline',
        to: path.join(projectRoot, 'src/app/icon.png'),
      }));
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
          additionalEntries: [{
            entryFile: 'src/modules/catalog/b/read.ts',
            importPath: '@/modules/catalog/b/read',
          }],
          runtimeKind: 'browser-safe',
        },
      ],
      allowedEntryEdges: [{ from: 'catalog.a', to: 'catalog.b' }],
    };
    usingProject({
      'src/modules/catalog/a/index.ts': "import { value } from '@/modules/catalog/b/internal';\nexport { value };\n",
      'src/modules/catalog/b/index.ts': "export { value } from './internal';\n",
      'src/modules/catalog/b/read.ts': "export { value } from './internal';\n",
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

      writeProjectFile(
        projectRoot,
        'src/modules/catalog/a/index.ts',
        "import { value } from '@/modules/catalog/b/read';\nexport { value };\n",
      );
      const additionalPublicEntry = evaluateModuleBoundaries(
        buildGraph(projectRoot),
        strictConfig,
      );
      expect(additionalPublicEntry.issues).toEqual([]);
    });
  });

  it('allows an entry family only for its exact eligible sources and targets', () => {
    const familyConfig: ModuleBoundaryConfig = {
      ...emptyConfig,
      publicEntries: [
        publicEntry('catalog.eligible', 'eligible'),
        publicEntry('catalog.outside', 'outside'),
        publicEntry('catalog.target', 'target'),
      ],
      allowedEntryFamilies: [{
        id: 'catalog-readers',
        sourceIds: ['catalog.eligible'],
        targetIds: ['catalog.target'],
      }],
    };
    usingProject({
      'src/modules/catalog/eligible/index.ts':
        "import { value } from '@/modules/catalog/target';\nexport const eligible = value;\n",
      'src/modules/catalog/outside/index.ts':
        "import { value } from '@/modules/catalog/target';\nexport const outside = value;\n",
      'src/modules/catalog/target/index.ts': 'export const value = 1;\n',
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(buildGraph(projectRoot), familyConfig);
      expect(report.issues).toEqual([
        expect.objectContaining({
          rule: 'disallowed-entry-edge',
          from: 'src/modules/catalog/outside/index.ts',
          to: 'src/modules/catalog/target/index.ts',
        }),
      ]);
    });
  });

  it.each([
    {
      name: 'unknown family source',
      allowedEntryFamilies: [{ id: 'family', sourceIds: ['catalog.unknown'], targetIds: ['catalog.b'] }],
      allowedEntryEdges: [],
      message: 'Allowed entry family family has unknown source catalog.unknown.',
    },
    {
      name: 'unknown family target',
      allowedEntryFamilies: [{ id: 'family', sourceIds: ['catalog.a'], targetIds: ['catalog.unknown'] }],
      allowedEntryEdges: [],
      message: 'Allowed entry family family has unknown target catalog.unknown.',
    },
    {
      name: 'duplicate family source',
      allowedEntryFamilies: [{ id: 'family', sourceIds: ['catalog.a', 'catalog.a'], targetIds: ['catalog.b'] }],
      allowedEntryEdges: [],
      message: 'Allowed entry family family has duplicate source catalog.a.',
    },
    {
      name: 'duplicate family target',
      allowedEntryFamilies: [{ id: 'family', sourceIds: ['catalog.a'], targetIds: ['catalog.b', 'catalog.b'] }],
      allowedEntryEdges: [],
      message: 'Allowed entry family family has duplicate target catalog.b.',
    },
    {
      name: 'duplicate family id',
      allowedEntryFamilies: [
        { id: 'family', sourceIds: ['catalog.a'], targetIds: ['catalog.b'] },
        { id: 'family', sourceIds: ['catalog.c'], targetIds: ['catalog.a'] },
      ],
      allowedEntryEdges: [],
      message: 'duplicate allowed entry family id family',
    },
    {
      name: 'duplicate explicit edge',
      allowedEntryFamilies: [],
      allowedEntryEdges: [
        { from: 'catalog.a', to: 'catalog.b' },
        { from: 'catalog.a', to: 'catalog.b' },
      ],
      message: 'duplicate allowed edge catalog.a -> catalog.b',
    },
    {
      name: 'family and explicit edge overlap',
      allowedEntryFamilies: [{ id: 'family', sourceIds: ['catalog.a'], targetIds: ['catalog.b'] }],
      allowedEntryEdges: [{ from: 'catalog.a', to: 'catalog.b' }],
      message: 'Allowed entry family family duplicates explicit edge catalog.a -> catalog.b.',
    },
    {
      name: 'entry family overlap',
      allowedEntryFamilies: [
        { id: 'first', sourceIds: ['catalog.a', 'catalog.c'], targetIds: ['catalog.b'] },
        { id: 'second', sourceIds: ['catalog.c'], targetIds: ['catalog.b'] },
      ],
      allowedEntryEdges: [],
      message: 'Allowed entry families first and second overlap at catalog.c -> catalog.b.',
    },
  ])('rejects $name', ({ allowedEntryFamilies, allowedEntryEdges, message }) => {
    const config: ModuleBoundaryConfig = {
      ...emptyConfig,
      publicEntries: [
        publicEntry('catalog.a', 'a'),
        publicEntry('catalog.b', 'b'),
        publicEntry('catalog.c', 'c'),
      ],
      allowedEntryFamilies,
      allowedEntryEdges,
    };
    usingProject({
      'src/modules/catalog/a/index.ts': 'export const a = true;\n',
      'src/modules/catalog/b/index.ts': 'export const b = true;\n',
      'src/modules/catalog/c/index.ts': 'export const c = true;\n',
    }, (projectRoot) => {
      expect(evaluateModuleBoundaries(buildGraph(projectRoot), config).issues).toContainEqual({
        rule: 'invalid-boundary-config',
        message,
      });
    });
  });

  it('requires strict resource files to have an explicit owner', () => {
    usingProject({
      'src/app/anchor.ts': 'export const anchor = true;\n',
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

  it('enforces runtime compatibility for registered and build consumers', () => {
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
          additionalEntries: [{
            entryFile: 'src/modules/catalog/ui/styles.css',
            importPath: '@/modules/catalog/ui/styles.css',
          }],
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
        { from: 'catalog.ui', to: 'catalog.server' },
        { from: 'catalog.build', to: 'catalog.ui' },
        { from: 'catalog.browser', to: 'catalog.ui' },
        { from: 'catalog.widget', to: 'catalog.server' },
      ],
    };
    usingProject({
      'src/modules/catalog/server/index.ts': "import 'server-only';\nexport type Secret = string;\n",
      'src/modules/catalog/ui/index.ts': "'use client';\nimport type { Secret } from '@/modules/catalog/server';\nexport type ViewSecret = Secret;\nexport const View = 'view';\n",
      'src/modules/catalog/ui/styles.css': '.view { display: block; }\n',
      'src/modules/catalog/build/index.ts': "import { View } from '@/modules/catalog/ui';\nvoid View;\n",
      'src/modules/catalog/browser/index.ts': "import { View } from '@/modules/catalog/ui';\nvoid View;\n",
      'src/modules/catalog/widget/index.ts': "import type { Secret } from '@/modules/catalog/server';\nexport type WidgetSecret = Secret;\n",
      'scripts/generate.ts': "import { View } from '@/modules/catalog/ui';\nvoid View;\n",
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(buildGraph(projectRoot, ['src', 'scripts']), runtimeConfig);
      expect(report.issues).toEqual(expect.arrayContaining([
        expect.objectContaining({
          rule: 'runtime-boundary',
          from: 'src/modules/catalog/ui/index.ts',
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
      expect(report.issues).not.toEqual(expect.arrayContaining([
        expect.objectContaining({
          rule: 'runtime-boundary',
          from: 'src/modules/catalog/ui/styles.css',
        }),
      ]));
    });
  });
});

function buildGraph(projectRoot: string, sourceRoots: readonly string[] = ['src']) {
  return buildImportGraph({ projectRoot, tsconfigPath: 'tsconfig.json', sourceRoots });
}

function publicEntry(
  id: string,
  directory: string,
): ModuleBoundaryConfig['publicEntries'][number] {
  return {
    id,
    sourceRoot: `src/modules/catalog/${directory}`,
    entryFile: `src/modules/catalog/${directory}/index.ts`,
    importPath: `@/modules/catalog/${directory}`,
    runtimeKind: 'browser-safe',
  };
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
      include: ['src', 'apps', 'scripts'],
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
