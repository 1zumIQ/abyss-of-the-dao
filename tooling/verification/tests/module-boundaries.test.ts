import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ModuleBoundaryConfig } from '@daoyuan/verification/module-boundaries/config';
import { selectEntryIds } from '@daoyuan/verification/module-boundaries/entry-selection';
import { buildImportGraph } from '@daoyuan/build-analysis/import-graph';
import { evaluateModuleBoundaries, expandEntryPatterns } from '@daoyuan/verification/module-boundaries/rules';

import { createAreaLookup, findArea } from '../module-boundaries/import-policy';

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
  it('preserves first-declared area precedence for exact and nested paths', () => {
    const parent = { id: 'parent', sourceRoot: 'src/search' };
    const child = { id: 'child', sourceRoot: 'src/search/query' };
    const duplicate = { ...child, id: 'second-child' };
    for (const areas of [[parent, child, duplicate], [child, duplicate, parent], [duplicate, parent, child]]) {
      const lookup = createAreaLookup(areas);
      for (const file of ['src/search', 'src/search/query', 'src/search/query/index.ts', 'src/searchable']) {
        expect(lookup(file)).toBe(findArea(file, areas));
      }
    }
  });

  it('treats a top-level use-server module as a legal client graph stop', () => {
    usingProject({
      'src/app/client.ts': "'use client';\nimport { save } from './action';\nvoid save;\n",
      'src/app/action.ts': "'use server';\nimport { readFile } from 'node:fs/promises';\nexport async function save() { return readFile('x'); }\n",
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(buildGraph(projectRoot), emptyConfig);
      expect(report.issues).toEqual([]);
    });
  });

  it.each([
    { name: '__VINEXT_BUILD_ID', allowed: true },
    { name: '__VINEXT_PRIVATE_KEY', allowed: false },
    { name: 'DATABASE_URL', allowed: false },
  ])('classifies browser environment value $name', ({ name, allowed }) => {
    usingProject({
      'src/app/client.ts': `'use client';\nvoid process.env.${name};\n`,
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(buildGraph(projectRoot), emptyConfig);
      expect(report.issues.some(({ rule }) => rule === 'client-runtime-poisoning')).toBe(!allowed);
    });
  });

  it('detects transitive client poisoning and file cycles', () => {
    usingProject({
      'src/app/client.ts': "'use client';\nimport { secret } from './secret';\nvoid secret;\n",
      'src/app/secret.ts': "import 'server-only';\nexport { value as secret } from './value';\n",
      'src/app/value.ts': "import './secret';\nexport const value = 1;\n",
      'src/app/other-client.ts': "'use client';\nimport './value';\n",
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(buildGraph(projectRoot), emptyConfig);
      expect(report.issues.some(({ rule }) => rule === 'file-cycle')).toBe(true);
      expect(report.issues.filter(({ rule }) => rule === 'client-runtime-poisoning')
        .map(({ from, to }) => [from, to])).toEqual([
        ['src/app/client.ts', 'src/app/secret.ts'],
        ['src/app/other-client.ts', 'src/app/secret.ts'],
      ]);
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
      expect(report.issues).toContainEqual(expect.objectContaining({
        rule: 'invalid-boundary-config',
      }));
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

  it('allows cohesive App features to use local shared and platform implementations', () => {
    usingProject({
      'apps/wiki/src/features/gallery/view.ts': [
        "import { label } from '../../shared/labels';",
        "import { origin } from '../../platform/assets';",
        'export const result = label + origin;',
      ].join('\n'),
      'apps/wiki/src/shared/labels.ts': "export const label = 'Gallery';\n",
      'apps/wiki/src/platform/assets.ts': "export const origin = '/assets';\n",
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(buildGraph(projectRoot, ['apps/wiki/src']), emptyConfig);
      expect(report.issues).toEqual([]);
    });
  });

  it.each([
    { kind: 'server-only marker', source: "import 'server-only';\nexport const result = 'secret';\n" },
    { kind: 'private environment', source: 'export const result = process.env.PRIVATE_TOKEN;\n' },
    { kind: 'Node builtin', source: "import { readFileSync } from 'node:fs';\nexport const result = readFileSync('secret');\n" },
  ])('rejects $kind reached through unregistered App-local features and shared code', ({ source }) => {
    usingProject({
      'apps/wiki/src/features/gallery/view.ts':
        "'use client';\nimport { result } from '../../shared/query';\nvoid result;\n",
      'apps/wiki/src/shared/query.ts': "export { result } from '../features/gallery/query';\n",
      'apps/wiki/src/features/gallery/query.ts': source,
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(buildGraph(projectRoot, ['apps/wiki/src']), emptyConfig);
      expect(report.issues).toEqual([
        expect.objectContaining({
          rule: 'client-runtime-poisoning',
          from: 'apps/wiki/src/features/gallery/view.ts',
          to: 'apps/wiki/src/features/gallery/query.ts',
        }),
      ]);
    });
  });

  it.each(['features/gallery', 'shared/catalog', 'platform/catalog'])(
    'rejects package and cross-App type imports of App-owned %s',
    (directory) => {
      usingProject({
        [`apps/wiki/src/${directory}/model.ts`]: 'export type Model = string;\n',
        'packages/fixture/src/consumer.ts':
          `import type { Model } from '../../../apps/wiki/src/${directory}/model';\nexport type Value = Model;\n`,
        'apps/workshop/src/consumer.ts':
          `import type { Model } from '../../wiki/src/${directory}/model';\nexport type Value = Model;\n`,
      }, (projectRoot) => {
        const report = evaluateModuleBoundaries(buildGraph(projectRoot, [
          'apps/wiki/src', 'apps/workshop/src', 'packages/fixture/src',
        ]), emptyConfig);
        expect(report.issues).toEqual(expect.arrayContaining([
          expect.objectContaining({
            rule: 'owned-source-imports-unowned',
            from: 'packages/fixture/src/consumer.ts',
            to: `apps/wiki/src/${directory}/model.ts`,
          }),
          expect.objectContaining({
            rule: 'owned-source-imports-unowned',
            from: 'apps/workshop/src/consumer.ts',
            to: `apps/wiki/src/${directory}/model.ts`,
          }),
        ]));
        expect(report.issues).toHaveLength(2);
      });
    },
  );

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
      publicEntries: [publicEntry('catalog.public', 'public')],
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
        "import { value } from '@/modules/catalog/public';\nimport { privateValue } from '../services/private';\nexport const composed = privateValue + value;\n",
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
      'src/app/page.ts': "import '@/modules/catalog/consumer';\n",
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

  it('requires exact public entries and registered edges in strict roots', () => {
    const strictConfig: ModuleBoundaryConfig = {
      ...emptyConfig,
      publicEntries: [
        publicEntry('catalog.a', 'a'),
        {
          ...publicEntry('catalog.b', 'b'),
          additionalEntries: [{
            entryFile: 'src/modules/catalog/b/read.ts',
            importPath: '@/modules/catalog/b/read',
          }],
        },
      ],
      allowedEntryEdges: [{ from: 'catalog.a', to: 'catalog.b' }],
    };
    usingProject({
      'src/app/page.ts':
        "import '@/modules/catalog/a';\nimport '@/modules/catalog/b';\nimport '@/modules/catalog/b/read';\n",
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

  it('reports explicit edges that no import uses', () => {
    const edgeConfig: ModuleBoundaryConfig = {
      ...emptyConfig,
      publicEntries: [
        publicEntry('catalog.reader', 'reader'),
        publicEntry('catalog.used', 'used'),
        publicEntry('catalog.stale', 'stale'),
      ],
      allowedEntryEdges: [
        { from: 'catalog.reader', to: 'catalog.used' },
        { from: 'catalog.reader', to: 'catalog.stale' },
      ],
    };
    usingProject({
      'src/app/page.ts': "import '@/modules/catalog/reader';\nimport '@/modules/catalog/stale';\n",
      'src/modules/catalog/reader/index.ts':
        "import { value } from '@/modules/catalog/used';\nexport const reader = value;\n",
      'src/modules/catalog/used/index.ts': 'export const value = 1;\n',
      'src/modules/catalog/stale/index.ts': 'export const stale = 1;\n',
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(buildGraph(projectRoot), edgeConfig);
      expect(report.issues).toEqual([
        expect.objectContaining({
          rule: 'unused-entry-edge',
          from: 'catalog.reader',
          to: 'catalog.stale',
        }),
      ]);
    });
  });

  it('reports public entries that no production or tooling import outside their area reaches', () => {
    const entryConfig: ModuleBoundaryConfig = {
      ...emptyConfig,
      publicEntries: [
        {
          ...publicEntry('catalog.reader', 'reader'),
          additionalEntries: ['internal', 'tested', 'tool'].map((leaf) => ({
            entryFile: `src/modules/catalog/reader/${leaf}.ts`,
            importPath: `@/modules/catalog/reader/${leaf}`,
          })),
        },
        { ...publicEntry('catalog.package', 'package'), importPath: '@scope/catalog/package' },
      ],
    };
    usingProject({
      'src/app/page.ts': "import { reader } from '@/modules/catalog/reader';\nexport default reader;\n",
      'src/app/page.test.ts': "import { tested } from '@/modules/catalog/reader/tested';\nvoid tested;\n",
      'src/modules/catalog/reader/index.ts': "import { internal } from './internal';\nexport const reader = internal;\n",
      'src/modules/catalog/reader/internal.ts': 'export const internal = 1;\n',
      'src/modules/catalog/reader/tested.ts': 'export const tested = 1;\n',
      'src/modules/catalog/reader/tool.ts': 'export const tool = 1;\n',
      'src/modules/catalog/package/index.ts': 'export const value = 1;\n',
      'tooling/profile.ts': "import { tool } from '@/modules/catalog/reader/tool';\nvoid tool;\n",
    }, (projectRoot) => {
      const graph = buildGraph(projectRoot);
      const unusedEntries = (...toolingRoots: string[]) => evaluateModuleBoundaries(
        graph,
        entryConfig,
        toolingRoots.length > 0 ? buildGraph(projectRoot, toolingRoots) : undefined,
      ).issues.map(({ rule, from }) => ({ rule, from }));

      expect(unusedEntries()).toEqual(['internal', 'tested', 'tool'].map((leaf) => ({
        rule: 'unused-public-entry',
        from: `src/modules/catalog/reader/${leaf}.ts`,
      })));
      expect(unusedEntries('tooling')).toEqual(['internal', 'tested'].map((leaf) => ({
        rule: 'unused-public-entry',
        from: `src/modules/catalog/reader/${leaf}.ts`,
      })));
    });
  });

  it('expands an imports pattern entry into the sources of its area and exempts them from use', () => {
    const providers = 'src/platform/providers';
    const patternConfig: ModuleBoundaryConfig = {
      ...emptyConfig,
      publicEntries: [
        {
          id: 'platform.providers',
          sourceRoot: providers,
          entryFile: `${providers}/cloudflare/*.ts`,
          importPath: '#provider/*',
          additionalEntries: [{ entryFile: `${providers}/cloudflare/database.ts`, importPath: '#provider/database' }],
          runtimeKind: 'browser-safe',
        },
        {
          id: 'platform.providers.notices',
          sourceRoot: `${providers}/cloudflare/notices.ts`,
          entryFile: `${providers}/cloudflare/notices.ts`,
          importPath: '#provider/notices',
          runtimeKind: 'browser-safe',
        },
      ],
    };
    usingProject({
      'package.json': `${JSON.stringify({ type: 'module', imports: { '#provider/*': `./${providers}/cloudflare/*.ts` } })}\n`,
      'src/app/page.ts': "import { blob } from '#provider/blob';\nimport { notices } from '#provider/notices';\nexport default [blob, notices];\n",
      [`${providers}/cloudflare/blob.ts`]: "import { helper } from './helper';\nexport const blob = helper;\n",
      [`${providers}/cloudflare/helper.ts`]: 'export const helper = 1;\n',
      [`${providers}/cloudflare/workflows/run.ts`]: 'export const run = 1;\n',
      [`${providers}/cloudflare/database.ts`]: 'export const database = 1;\n',
      [`${providers}/cloudflare/notices.ts`]: 'export const notices = 1;\n',
      [`${providers}/redis.ts`]: 'export const redis = 1;\n',
    }, (projectRoot) => {
      const graph = buildGraph(projectRoot);
      const { expanded, patternEntryFiles } = expandEntryPatterns(graph, patternConfig);
      const [area] = expanded.publicEntries;
      expect([area!, ...area!.additionalEntries ?? []].map(({ entryFile, importPath }) => [entryFile, importPath]).sort())
        .toEqual([
          [`${providers}/cloudflare/blob.ts`, '#provider/blob'],
          [`${providers}/cloudflare/database.ts`, '#provider/database'],
          [`${providers}/cloudflare/helper.ts`, '#provider/helper'],
          [`${providers}/cloudflare/workflows/run.ts`, '#provider/workflows/run'],
        ]);
      expect([...patternEntryFiles].sort()).toEqual([
        `${providers}/cloudflare/blob.ts`,
        `${providers}/cloudflare/helper.ts`,
        `${providers}/cloudflare/workflows/run.ts`,
      ]);
      // An exact entry must still be used; the sources the pattern exposes need not be.
      expect(evaluateModuleBoundaries(graph, patternConfig).issues).toEqual([
        expect.objectContaining({ rule: 'unused-public-entry', from: `${providers}/cloudflare/database.ts` }),
      ]);

      const unmatched = {
        ...patternConfig,
        publicEntries: [{ ...patternConfig.publicEntries[0]!, entryFile: `${providers}/vercel/*.ts`, additionalEntries: [] }],
      };
      expect(evaluateModuleBoundaries(graph, unmatched).issues).toEqual(expect.arrayContaining([
        expect.objectContaining({
          rule: 'missing-public-entry',
          from: `${providers}/vercel/*.ts`,
          message: 'Registered public entry pattern of platform.providers matches no production source of the area.',
        }),
      ]));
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
      'src/app/page.ts': "import '@/modules/catalog/eligible';\nimport '@/modules/catalog/outside';\n",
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

  describe('entry predicates', () => {
    const registered = {
      publicEntries: [
        publicEntry('catalog.reader', 'reader', 'client'),
        publicEntry('catalog.writer', 'writer', 'client'),
        publicEntry('catalog.server', 'server', 'server'),
        { ...publicEntry('design.tokens', 'tokens'), ...designPaths('tokens') },
        { ...publicEntry('design.button', 'button', 'client'), ...designPaths('button') },
      ],
      privateAreas: [
        { id: 'design.internal', sourceRoot: 'src/modules/design/internal', runtimeKind: 'browser-safe' as const },
      ],
    };
    const predicateConfig: ModuleBoundaryConfig = {
      ...emptyConfig,
      ...registered,
      allowedEntryFamilies: [{
        id: 'catalog-design-system',
        sourceIds: selectEntryIds(registered, { under: ['src/modules/catalog'] }),
        targetIds: selectEntryIds(registered, { under: ['src/modules/design'], publicEntriesOnly: true }),
      }],
    };
    const projectFiles = {
      'src/modules/catalog/reader/index.ts': "'use client';\nexport const reader = 1;\n",
      'src/modules/catalog/writer/index.ts': "'use client';\nexport const writer = 1;\n",
      'src/modules/catalog/server/index.ts': "import 'server-only';\nexport const server = 1;\n",
      'src/modules/design/tokens/index.ts': 'export const tokens = 1;\n',
      'src/modules/design/button/index.ts': "'use client';\nexport const button = 1;\n",
      'src/modules/design/internal/scale.ts': 'export const scale = 1;\n',
    };
    const boundaryIssues = (projectRoot: string) => evaluateModuleBoundaries(
      buildGraph(projectRoot),
      predicateConfig,
    ).issues
      .filter(({ rule }) => rule !== 'unused-public-entry')
      .map(({ rule, from, to }) => ({ rule, from, to }));

    it('resolves into exact IDs by owning root, runtime kind and visibility', () => {
      expect(selectEntryIds(registered, { under: ['src/modules/catalog'], runtimeKinds: ['client'] }))
        .toEqual(['catalog.reader', 'catalog.writer']);
      expect(selectEntryIds(registered, { under: ['src/modules/design'] }))
        .toEqual(['design.tokens', 'design.button', 'design.internal']);
      expect(selectEntryIds(registered, { under: ['src/modules/design'], publicEntriesOnly: true }))
        .toEqual(['design.tokens', 'design.button']);
      expect(() => selectEntryIds(registered, { under: ['src/modules/missing'] }))
        .toThrow('selects no registered area');
    });

    it('grants every selected target without an explicit edge', () => {
      usingProject({
        ...projectFiles,
        'src/modules/catalog/reader/index.ts':
          "'use client';\nimport { button } from '@/modules/design/button';\nimport { tokens } from '@/modules/design/tokens';\nexport const reader = button + tokens;\n",
      }, (projectRoot) => {
        expect(boundaryIssues(projectRoot)).toEqual([]);
      });
    });

    it('keeps the runtime-kind check for selected pairs', () => {
      usingProject({
        ...projectFiles,
        'src/modules/catalog/server/index.ts':
          "import 'server-only';\nimport { button } from '@/modules/design/button';\nexport const server = button;\n",
      }, (projectRoot) => {
        expect(boundaryIssues(projectRoot)).toEqual([{
          rule: 'runtime-boundary',
          from: 'src/modules/catalog/server/index.ts',
          to: 'src/modules/design/button/index.ts',
        }]);
      });
    });

    it('keeps cross-module imports between selected sources and private targets denied', () => {
      usingProject({
        ...projectFiles,
        'src/modules/catalog/writer/index.ts': [
          "'use client';",
          "import { reader } from '@/modules/catalog/reader';",
          "import { scale } from '@/modules/design/internal/scale';",
          'export const writer = reader + scale;',
        ].join('\n'),
      }, (projectRoot) => {
        expect(boundaryIssues(projectRoot)).toEqual([
          {
            rule: 'disallowed-entry-edge',
            from: 'src/modules/catalog/writer/index.ts',
            to: 'src/modules/catalog/reader/index.ts',
          },
          {
            rule: 'disallowed-entry-edge',
            from: 'src/modules/catalog/writer/index.ts',
            to: 'src/modules/design/internal/scale.ts',
          },
        ]);
      });
    });
  });

  it.each([
    {
      name: 'unknown family source',
      allowedEntryFamilies: [{ id: 'family', sourceIds: ['catalog.unknown'], targetIds: ['catalog.b'] }],
      allowedEntryEdges: [],
    },
    {
      name: 'unknown family target',
      allowedEntryFamilies: [{ id: 'family', sourceIds: ['catalog.a'], targetIds: ['catalog.unknown'] }],
      allowedEntryEdges: [],
    },
    {
      name: 'duplicate family source',
      allowedEntryFamilies: [{ id: 'family', sourceIds: ['catalog.a', 'catalog.a'], targetIds: ['catalog.b'] }],
      allowedEntryEdges: [],
    },
    {
      name: 'duplicate family target',
      allowedEntryFamilies: [{ id: 'family', sourceIds: ['catalog.a'], targetIds: ['catalog.b', 'catalog.b'] }],
      allowedEntryEdges: [],
    },
    {
      name: 'duplicate family id',
      allowedEntryFamilies: [
        { id: 'family', sourceIds: ['catalog.a'], targetIds: ['catalog.b'] },
        { id: 'family', sourceIds: ['catalog.c'], targetIds: ['catalog.a'] },
      ],
      allowedEntryEdges: [],
    },
    {
      name: 'duplicate explicit edge',
      allowedEntryFamilies: [],
      allowedEntryEdges: [
        { from: 'catalog.a', to: 'catalog.b' },
        { from: 'catalog.a', to: 'catalog.b' },
      ],
    },
    {
      name: 'family and explicit edge overlap',
      allowedEntryFamilies: [{ id: 'family', sourceIds: ['catalog.a'], targetIds: ['catalog.b'] }],
      allowedEntryEdges: [{ from: 'catalog.a', to: 'catalog.b' }],
    },
    {
      name: 'entry family overlap',
      allowedEntryFamilies: [
        { id: 'first', sourceIds: ['catalog.a', 'catalog.c'], targetIds: ['catalog.b'] },
        { id: 'second', sourceIds: ['catalog.c'], targetIds: ['catalog.b'] },
      ],
      allowedEntryEdges: [],
    },
    {
      name: 'explicit edge to an exclusive family target',
      allowedEntryFamilies: [{ id: 'family', sourceIds: ['catalog.a'], targetIds: ['catalog.b'], exclusive: true as const }],
      allowedEntryEdges: [{ from: 'catalog.c', to: 'catalog.b' }],
    },
    {
      name: 'open family granting an exclusive family target',
      allowedEntryFamilies: [
        { id: 'family', sourceIds: ['catalog.a'], targetIds: ['catalog.b'], exclusive: true as const },
        { id: 'open', sourceIds: ['catalog.c'], targetIds: ['catalog.b'] },
      ],
      allowedEntryEdges: [],
    },
  ])('rejects $name', ({ allowedEntryFamilies, allowedEntryEdges }) => {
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
      expect(evaluateModuleBoundaries(buildGraph(projectRoot), config).issues)
        .toContainEqual(expect.objectContaining({ rule: 'invalid-boundary-config' }));
    });
  });

  it('rejects a forbidden import even before its package resolves', () => {
    const config: ModuleBoundaryConfig = {
      ...emptyConfig,
      publicEntries: [publicEntry('catalog.a', 'a'), publicEntry('catalog.b', 'b')],
      forbiddenImports: [{
        sourceRoot: 'src/modules/catalog/a',
        packageName: '@acme/sibling',
        declaredBy: 'catalog-readers member catalog.a',
      }],
    };
    usingProject({
      'src/app/page.ts': "import '@/modules/catalog/a';\nimport '@/modules/catalog/b';\n",
      'src/modules/catalog/a/index.ts': "import type { Report } from '@acme/sibling/report';\nexport const a: Report | null = null;\n",
      'src/modules/catalog/b/index.ts': "import type { Report } from '@acme/sibling/report';\nexport const b: Report | null = null;\n",
    }, (projectRoot) => {
      expect(evaluateModuleBoundaries(buildGraph(projectRoot), config).issues
        .filter(({ rule }) => rule === 'forbidden-import')).toEqual([{
        rule: 'forbidden-import',
        from: 'src/modules/catalog/a/index.ts',
        to: '@acme/sibling/report',
        message: '@acme/sibling must never be imported here (forbidden by catalog-readers member catalog.a).',
      }]);
    });
  });

  describe('entry closures', () => {
    const kernelRoot = 'src/modules/kit/host-operations';
    const kernelEntry = `${kernelRoot}/index.ts`;
    const kernelConfig = closureConfig(
      [widgetEntry('kit.host-operations', kernelEntry)],
      { entryId: 'kit.host-operations', entryFiles: [kernelEntry], allowedRoots: [kernelRoot] },
    );

    it('allows sibling kernel files, type-only imports from outside and other packages', () => {
      usingProject({
        [kernelEntry]: [
          "import { scope } from './scope';",
          "import type { Plan } from '../domain';",
          "import { v4 } from 'uuid';",
          'export const plan: Plan | null = null;',
          'export { scope, v4 };',
        ].join('\n'),
        [`${kernelRoot}/scope.ts`]: "export type { Plan } from '../domain';\nexport const scope = 1;\n",
        'src/modules/kit/domain/index.ts': "import { z } from 'zod';\nexport type Plan = string;\nexport const schema = z.string();\n",
      }, (projectRoot) => {
        const issues = evaluateModuleBoundaries(buildGraph(projectRoot), kernelConfig).issues;
        expect(issues.filter(({ rule }) => rule === 'entry-closure' || rule === 'invalid-boundary-config')).toEqual([]);
      });
    });

    it('rejects a file outside the allowed roots reached through a kernel helper, without walking it', () => {
      usingProject({
        [kernelEntry]: "export { scope } from './scope';\n",
        [`${kernelRoot}/scope.ts`]: "import { schema } from '../domain';\nexport const scope = schema;\n",
        'src/modules/kit/domain/index.ts': "import { z } from 'zod';\nexport const schema = z.string();\n",
      }, (projectRoot) => {
        expect(closureIssues(projectRoot, kernelConfig)).toEqual([{
          rule: 'entry-closure',
          from: kernelEntry,
          to: 'src/modules/kit/domain/index.ts',
          message: `kit.host-operations closure reaches src/modules/kit/domain/index.ts outside ${kernelRoot} through ${kernelEntry} -> ${kernelRoot}/scope.ts -> src/modules/kit/domain/index.ts.`,
        }]);
      });
    });

    it('rejects a forbidden package subpath imported two levels deep', () => {
      usingProject({
        [kernelEntry]: "export { scope } from './scope';\n",
        [`${kernelRoot}/scope.ts`]: "import { schema } from './schema';\nexport const scope = schema;\n",
        [`${kernelRoot}/schema.ts`]: "import { z } from 'zod/v4';\nexport const schema = z.string();\n",
      }, (projectRoot) => {
        expect(closureIssues(projectRoot, kernelConfig)).toEqual([{
          rule: 'entry-closure',
          from: kernelEntry,
          to: 'zod/v4',
          message: `kit.host-operations closure imports forbidden package zod/v4 through ${kernelEntry} -> ${kernelRoot}/scope.ts -> ${kernelRoot}/schema.ts (forbidden by packages/kit).`,
        }]);
      });
    });

    it('follows dynamic imports but not import types', () => {
      usingProject({
        [kernelEntry]: [
          "type Loaded = import('../types').Loaded;",
          "export const load = (): Promise<Loaded> => import('../domain');",
        ].join('\n'),
        'src/modules/kit/domain/index.ts': 'export const schema = 1;\n',
        'src/modules/kit/types/index.ts': "export type Loaded = typeof import('../domain');\n",
      }, (projectRoot) => {
        expect(closureIssues(projectRoot, kernelConfig)).toEqual([
          expect.objectContaining({ rule: 'entry-closure', to: 'src/modules/kit/domain/index.ts' }),
        ]);
      });
    });

    it.each([
      { specifier: '../runtime/host-operations', reached: null },
      { specifier: '../runtime', reached: 'src/modules/runtime/index.ts' },
    ])('holds a widget entry importing $specifier to the Runtime host-operations root', ({ specifier, reached }) => {
      const widgetFile = 'src/modules/widget/index.ts';
      const config = closureConfig([
        widgetEntry('kit.widget', widgetFile),
        widgetEntry('kit.runtime', 'src/modules/runtime/index.ts'),
      ], {
        entryId: 'kit.widget',
        entryFiles: [widgetFile],
        allowedRoots: ['src/modules/widget', 'src/modules/runtime/host-operations'],
      });
      usingProject({
        [widgetFile]: `import { connect } from '${specifier}';\nexport const widget = connect;\n`,
        'src/modules/runtime/index.ts': "import { z } from 'zod';\nexport { connect } from './host-operations';\nexport const schema = z.string();\n",
        'src/modules/runtime/host-operations/index.ts': "import { frame } from './frame';\nexport const connect = frame;\n",
        'src/modules/runtime/host-operations/frame.ts': 'export const frame = 1;\n',
      }, (projectRoot) => {
        expect(closureIssues(projectRoot, config)).toEqual(reached ? [{
          rule: 'entry-closure',
          from: widgetFile,
          to: reached,
          message: `kit.widget closure reaches ${reached} outside src/modules/widget, src/modules/runtime/host-operations through ${widgetFile} -> ${reached}.`,
        }] : []);
      });
    });

    it('rejects a closure of an unknown entry, a private area or a root without sources', () => {
      const config: ModuleBoundaryConfig = {
        ...kernelConfig,
        privateAreas: [{ id: 'kit.domain', sourceRoot: 'src/modules/kit/domain', runtimeKind: 'widget' }],
        entryClosures: [
          { ...kernelConfig.entryClosures![0], entryId: 'kit.missing', allowedRoots: ['src/modules/kit/missing'] },
          { ...kernelConfig.entryClosures![0], entryId: 'kit.domain' },
        ],
      };
      usingProject({
        [kernelEntry]: 'export const scope = 1;\n',
        'src/modules/kit/domain/index.ts': 'export const schema = 1;\n',
      }, (projectRoot) => {
        expect(evaluateModuleBoundaries(buildGraph(projectRoot), config).issues
          .filter(({ rule }) => rule === 'invalid-boundary-config')
          .map(({ message }) => message)).toEqual([
          'Entry closure kit.domain names a private area; only a public entry has a closure.',
          'Unknown entry closure kit.missing.',
          'Entry closure kit.missing allows root src/modules/kit/missing, which owns no production source.',
        ]);
      });
    });
  });

  it('requires strict resource files to have an explicit owner', () => {
    usingProject({
      'src/app/anchor.ts': 'export const anchor = true;\n',
      'src/generated/catalog/record.json': '{"id":1}\n',
      'src/generated/catalog/tsconfig.json': '{"compilerOptions":{}}\n',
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

  it('requires imported stylesheets to exist', () => {
    usingProject({
      'src/app/view.ts': [
        "import './present.css';",
        "import './missing.css';",
        "import styles from './missing.module.css';",
        "import 'installed/style.css';",
        "import 'installed/absent.css';",
        'void styles;',
        '',
      ].join('\n'),
      'src/app/present.css': '.view { display: block; }\n',
      'node_modules/installed/package.json': '{"name":"installed"}\n',
      'node_modules/installed/style.css': '.installed { display: block; }\n',
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(buildGraph(projectRoot), emptyConfig);
      expect(report.issues.filter(({ rule }) => rule === 'missing-stylesheet')
        .map(({ from, to }) => `${from} -> ${to}`).sort()).toEqual([
        'src/app/view.ts -> ./missing.css',
        'src/app/view.ts -> ./missing.module.css',
        'src/app/view.ts -> installed/absent.css',
      ]);
    });
  });

  it('enforces runtime compatibility for registered and build consumers', () => {
    const runtimeConfig: ModuleBoundaryConfig = {
      ...emptyConfig,
      publicEntries: [
        publicEntry('catalog.server', 'server', 'server'),
        {
          ...publicEntry('catalog.ui', 'ui', 'client'),
          additionalEntries: [{
            entryFile: 'src/modules/catalog/ui/styles.css',
            importPath: '@/modules/catalog/ui/styles.css',
          }],
        },
        publicEntry('catalog.build', 'build', 'build'),
        publicEntry('catalog.browser', 'browser'),
        publicEntry('catalog.widget', 'widget', 'widget'),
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
      'src/modules/catalog/server/tsconfig.json': '{"compilerOptions":{}}\n',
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
      for (const from of [
        'src/modules/catalog/server/tsconfig.json',
        'src/modules/catalog/ui/styles.css',
      ]) {
        expect(report.issues).not.toContainEqual(expect.objectContaining({
          rule: 'runtime-boundary',
          from,
        }));
      }
    });
  });
});

function buildGraph(projectRoot: string, sourceRoots: readonly string[] = ['src']) {
  return buildImportGraph({ projectRoot, tsconfigPath: 'tsconfig.json', sourceRoots });
}

function publicEntry(
  id: string,
  directory: string,
  runtimeKind: ModuleBoundaryConfig['publicEntries'][number]['runtimeKind'] = 'browser-safe',
): ModuleBoundaryConfig['publicEntries'][number] {
  return {
    id,
    sourceRoot: `src/modules/catalog/${directory}`,
    entryFile: `src/modules/catalog/${directory}/index.ts`,
    importPath: `@/modules/catalog/${directory}`,
    runtimeKind,
  };
}

function widgetEntry(id: string, entryFile: string): ModuleBoundaryConfig['publicEntries'][number] {
  return {
    id,
    sourceRoot: entryFile,
    entryFile,
    importPath: `@/${entryFile.replace(/^src\//u, '').replace(/\/index\.ts$/u, '')}`,
    runtimeKind: 'widget',
  };
}

function closureConfig(
  publicEntries: ModuleBoundaryConfig['publicEntries'],
  closure: Omit<NonNullable<ModuleBoundaryConfig['entryClosures']>[number], 'forbiddenPackages' | 'declaredBy'>,
): ModuleBoundaryConfig {
  return {
    ...emptyConfig,
    publicEntries,
    entryClosures: [{ ...closure, forbiddenPackages: ['zod'], declaredBy: 'packages/kit' }],
  };
}

function closureIssues(projectRoot: string, config: ModuleBoundaryConfig) {
  const issues = evaluateModuleBoundaries(buildGraph(projectRoot), config).issues;
  expect(issues.filter(({ rule }) => rule === 'invalid-boundary-config')).toEqual([]);
  return issues.filter(({ rule }) => rule === 'entry-closure');
}

function designPaths(directory: string) {
  return {
    sourceRoot: `src/modules/design/${directory}`,
    entryFile: `src/modules/design/${directory}/index.ts`,
    importPath: `@/modules/design/${directory}`,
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
