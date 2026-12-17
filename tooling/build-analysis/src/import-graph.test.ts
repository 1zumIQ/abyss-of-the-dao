import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildImportGraph, readModuleFacts } from './import-graph';
import { createProjectModuleResolver, resolvePackageImportsTargets } from './module-resolver';

function usingProject(files: Record<string, string>, check: (root: string) => void): void {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-import-graph-'));
  try {
    const config = { compilerOptions: { module: 'ESNext', moduleResolution: 'Bundler', allowJs: true }, include: ['src', 'apps', 'packages'] };
    for (const [file, content] of Object.entries({ 'tsconfig.json': JSON.stringify(config), ...files })) {
      const target = path.join(root, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
    }
    check(root);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}

describe('static import graph', () => {
  it('distinguishes static, dynamic and type-only edges while collecting environment access', () => {
    usingProject({
      'src/app/consumer.ts': [
        "'use client';",
        "import { value } from './dependency';",
        "export { value } from './dependency';",
        "import type { Kind } from './dependency';",
        "export type { Kind } from './dependency';",
        "import legacy = require('./dependency');",
        "void import('./dependency');",
        "void require('./dependency');",
        "type Loaded = import('./dependency').Kind;",
        "new Worker(new URL('./dependency.ts', import.meta.url), { type: 'module' });",
        "new URL('./asset.svg', import.meta.url);",
        "new Worker(new URL('./external.js', otherOrigin));",
        'void process.env.PUBLIC_NAME;',
        "void process.env['QUOTED_NAME'];",
        'void process.env[value];',
      ].join('\n'),
      'src/app/dependency.ts': "export const value = 'KEY'; export type Kind = string;",
    }, (projectRoot) => {
      const graph = buildImportGraph({ projectRoot, sourceRoots: ['src'] });
      const consumer = graph.nodes.get(path.join(projectRoot, 'src/app/consumer.ts'))!;
      expect(consumer.imports.map(({ typeOnly, dynamic }) => [typeOnly, dynamic])).toEqual([
        [false, false], [false, false], [true, false], [true, false],
        [false, false], [false, true], [false, true], [true, true], [false, true],
      ]);
      expect(consumer.imports.every(({ to }) => to === path.join(projectRoot, 'src/app/dependency.ts'))).toBe(true);
      expect([...consumer.directives]).toEqual(['use client']);
      expect([...consumer.environmentVariables]).toEqual(['PUBLIC_NAME', 'QUOTED_NAME']);
      expect(consumer.hasDynamicEnvironmentAccess).toBe(true);
    });
  });

  it('resolves a workspace export of generated JavaScript to its runtime file', () => {
    usingProject({
      'packages/generated/package.json': `${JSON.stringify({
        name: '@daoyuan/generated-fixture',
        type: 'module',
        exports: { './loader': './generated/loader.js' },
      }, null, 2)}\n`,
      'packages/generated/generated/loader.js': 'export const solve = () => null;\n',
      'packages/generated/generated/loader.d.ts': 'export declare const solve: () => null;\n',
      'src/app/page.ts': "import { solve } from '@daoyuan/generated-fixture/loader';\nvoid solve;\n",
    }, (projectRoot) => {
      fs.mkdirSync(path.join(projectRoot, 'node_modules/@daoyuan'), { recursive: true });
      fs.symlinkSync(
        path.join(projectRoot, 'packages/generated'),
        path.join(projectRoot, 'node_modules/@daoyuan/generated-fixture'),
        'dir',
      );
      const page = buildImportGraph({ projectRoot, sourceRoots: ['src'] }).nodes.get(path.join(projectRoot, 'src/app/page.ts'));
      expect(page?.imports).toEqual([
        expect.objectContaining({
          specifier: '@daoyuan/generated-fixture/loader',
          to: path.join(projectRoot, 'packages/generated/generated/loader.js'),
        }),
      ]);
    });
  });

  it('resolves an App imports pattern, an exact key taking precedence', () => {
    const imports = {
      '#app/provider/*': './src/providers/cloudflare/*.ts',
      '#app/provider/image': './src/providers/client/image.ts',
      '#app/provider/database': { 'app-node': './tooling/database.ts', default: './src/providers/cloudflare/database.ts' },
    };
    usingProject({
      'apps/app/package.json': `${JSON.stringify({ name: '@fixture/app', imports })}\n`,
      'apps/app/src/page.ts': [
        "import { blob } from '#app/provider/blob';",
        "import { run } from '#app/provider/workflows/run';",
        "import { image } from '#app/provider/image';",
        "import { database } from '#app/provider/database';",
        'void [blob, run, image, database];',
      ].join('\n'),
      'apps/app/src/providers/cloudflare/blob.ts': 'export const blob = 1;\n',
      'apps/app/src/providers/cloudflare/workflows/run.ts': 'export const run = 1;\n',
      'apps/app/src/providers/cloudflare/database.ts': 'export const database = 1;\n',
      'apps/app/src/providers/client/image.ts': 'export const image = 1;\n',
    }, (projectRoot) => {
      const page = buildImportGraph({ projectRoot, sourceRoots: ['apps/app/src'] })
        .nodes.get(path.join(projectRoot, 'apps/app/src/page.ts'));
      expect(page?.imports.map(({ to }) => path.relative(projectRoot, to ?? ''))).toEqual([
        'apps/app/src/providers/cloudflare/blob.ts',
        'apps/app/src/providers/cloudflare/workflows/run.ts',
        'apps/app/src/providers/client/image.ts',
        'apps/app/src/providers/cloudflare/database.ts',
      ]);
    });
    expect(resolvePackageImportsTargets(imports, '#app/provider/*')).toEqual(['./src/providers/cloudflare/*.ts']);
  });

  it('preserves resource query resolution', () => {
    usingProject({
      'src/app/consumer.ts': "import icon from './icon.png?inline';\nvoid icon;\n",
      'src/app/icon.png': 'fixture',
    }, (projectRoot) => {
      const graph = buildImportGraph({ projectRoot, sourceRoots: ['src'] });
      const consumer = graph.nodes.get(path.join(projectRoot, 'src/app/consumer.ts'));
      expect(consumer?.imports[0]).toEqual(expect.objectContaining({
        specifier: './icon.png?inline',
        to: path.join(projectRoot, 'src/app/icon.png'),
      }));
    });
  });
});

describe('Vue SFC static import graph', () => {
  it('includes both script blocks, exact SFC line numbers, type edges, directives and environment access', () => {
    usingProject({
      'src/entry.ts': "import Panel from './Panel.vue'; void Panel;",
      'src/Panel.vue': [
        '<template><div>import fake from "./unrelated"</div></template>',
        '<script lang="ts">',
        "'use client';",
        "export { shared } from './shared';",
        'export default {};',
        '</script>',
        '<script setup lang="ts">',
        "import type { Item } from './types';",
        "import { operation } from './operation';",
        'const item: Item = operation();',
        'void process.env.KNOWN_NAME;',
        'void process.env[item.key];',
        '</script>',
      ].join('\n'),
      'src/shared.ts': 'export const shared = true;',
      'src/types.ts': 'export type Item = { key: string };',
      'src/operation.ts': 'export const operation = () => ({ key: "unknown" });',
    }, (root) => {
      const graph = buildImportGraph({ projectRoot: root, sourceRoots: ['src'] });
      const panel = graph.nodes.get(path.join(root, 'src/Panel.vue'))!;
      expect(graph.nodes.get(path.join(root, 'src/entry.ts'))?.imports[0]?.to).toBe(panel.file);
      expect(panel.imports.map(({ specifier, typeOnly, line }) => ({ specifier, typeOnly, line }))).toEqual([
        { specifier: './shared', typeOnly: false, line: 4 },
        { specifier: './types', typeOnly: true, line: 8 },
        { specifier: './operation', typeOnly: false, line: 9 },
      ]);
      expect(panel.directives.has('use client')).toBe(true);
      expect([...panel.environmentVariables]).toEqual(['KNOWN_NAME']);
      expect(panel.hasDynamicEnvironmentAccess).toBe(true);
    });
  });
  it('follows external script src to its transitive server import and does not replace the SFC with a type shim', () => {
    usingProject({
      'src/entry.ts': "'use client'; import Panel from './Panel.vue'; void Panel;",
      'src/Panel.vue': '<script src="./panel.ts" lang="ts"></script><template><div /></template>',
      'src/Panel.vue.d.ts': 'declare const Panel: unknown; export default Panel;',
      'src/panel.ts': "import 'server-only'; export default {};",
    }, (root) => {
      const graph = buildImportGraph({ projectRoot: root, sourceRoots: ['src'] });
      expect(graph.nodes.get(path.join(root, 'src/entry.ts'))?.imports[0]?.to).toBe(path.join(root, 'src/Panel.vue'));
      expect(graph.nodes.get(path.join(root, 'src/Panel.vue'))?.imports[0]).toMatchObject({ specifier: './panel.ts', dynamic: false, typeOnly: false, to: path.join(root, 'src/panel.ts') });
      expect(graph.nodes.get(path.join(root, 'src/panel.ts'))?.imports.map(({ specifier }) => specifier)).toEqual(['server-only']);
    });
  });
  it('resolves relative extensionless, app aliases, workspace Vue exports and resource queries', () => {
    usingProject({
      'apps/scripts/src/entry.ts': 'export const entry = true;',
      'apps/scripts/src/local.vue': '<template><div /></template>',
      'packages/ui/package.json': JSON.stringify({ name: '@test/ui', exports: { './panel': './src/Panel.vue' } }),
      'packages/ui/src/Panel.vue': '<template><div /></template>',
      'packages/ui/src/Panel.d.vue.ts': 'declare const Panel: unknown; export default Panel;',
    }, (root) => {
      const resolver = createProjectModuleResolver(root);
      const entry = path.join(root, 'apps/scripts/src/entry.ts');
      for (const specifier of ['./local', './local.vue?vue&type=script', '@/local.vue']) {
        expect(resolver.resolveLocalModule(entry, specifier)).toBe(path.join(root, 'apps/scripts/src/local.vue'));
      }
      expect(resolver.resolveLocalModule(entry, '@test/ui/panel')).toBe(path.join(root, 'packages/ui/src/Panel.vue'));
    });
  });
  it('does not treat template text or commented-out scripts as runtime imports, and excludes test components', () => {
    usingProject({
      'src/entry.ts': 'export const entry = true;',
      'src/Panel.vue': '<!-- <script>import "secret";</script> --><template><pre>import "other";</pre></template><style src="./panel.css" />',
      'src/panel.css': '.panel { display: block; }',
      'src/Panel.test.vue': '<script setup>import "test-only";</script>',
    }, (root) => {
      const graph = buildImportGraph({ projectRoot: root, sourceRoots: ['src'] });
      expect(graph.nodes.get(path.join(root, 'src/Panel.vue'))?.imports.map((edge) => edge.specifier)).toEqual(['./panel.css']);
      expect(graph.nodes.has(path.join(root, 'src/Panel.test.vue'))).toBe(false);
    });
  });
  it('records whether a module reads process.argv', () => {
    usingProject({
      'src/cli.ts': 'const [command] = process.argv.slice(2);\nexport { command };',
      'src/library.ts': [
        '// process.argv is read by the caller.',
        "const text = 'process.argv';",
        'export const parse = (options: { argv: string[] }) => [text, options.argv, process.env.ARGV];',
      ].join('\n'),
    }, (root) => {
      expect(readModuleFacts(path.join(root, 'src/cli.ts')).readsProcessArgv).toBe(true);
      expect(readModuleFacts(path.join(root, 'src/library.ts')).readsProcessArgv).toBe(false);
    });
  });
  it.each([
    '<script setup src="./hidden.ts"></script>',
    '<script setup lang="coffee">import hidden from "./hidden"</script>',
    '<script>export default {}</script><script>import "./hidden"</script>',
  ])('fails closed instead of silently missing an invalid or unsupported SFC', (content) => {
    usingProject({ 'src/entry.ts': 'export const entry = true;', 'src/Bad.vue': content }, (root) => {
      expect(() => buildImportGraph({ projectRoot: root, sourceRoots: ['src'] })).toThrow(/Cannot analyze Vue/u);
    });
  });
});
