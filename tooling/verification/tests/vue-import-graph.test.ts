import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildImportGraph } from '@daoyuan/verification/module-boundaries/graph';
import { createProjectModuleResolver } from '@daoyuan/verification/module-boundaries/resolver';
import { evaluateModuleBoundaries } from '@daoyuan/verification/module-boundaries/rules';

function usingProject(files: Record<string, string>, check: (root: string) => void): void {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-vue-graph-'));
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
      const report = evaluateModuleBoundaries(graph, { srcTopLevelRoots: ['src'], strictSourceRoots: [], retiredSourceRoots: [], publicEntries: [], privateAreas: [], testSupportEntries: [], allowedEntryEdges: [], allowedEntryFamilies: [] });
      expect(report.issues.some((issue) => issue.rule === 'client-runtime-poisoning')).toBe(true);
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
