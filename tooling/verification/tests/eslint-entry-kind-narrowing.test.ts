import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';

import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { moduleBoundaryConfig } from '../module-boundaries/config';
import { createModuleBoundaryPlugin } from '../module-boundaries/eslint-plugin.mjs';
import { createProjectModuleResolver } from '../module-boundaries/resolver';

const kinds = "'character' | 'regex' | 'script' | 'worldbook'";

const files: Record<string, string> = {
  'tsconfig.json': JSON.stringify({
    compilerOptions: {
      target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, lib: ['ES2022', 'DOM'],
    },
    include: ['packages'],
  }),
  'packages/domain/src/entry-content/kinds/index.ts': [
    "export const WORKSHOP_ENTRY_KINDS = ['worldbook', 'character', 'regex', 'script'] as const;",
    'export type WorkshopEntryKind = typeof WORKSHOP_ENTRY_KINDS[number];',
  ].join('\n'),
  'packages/domain/src/entry-content/facts/index.ts': [
    "import type { WorkshopEntryKind } from '../kinds/index';",
    "export const isScript = (kind: WorkshopEntryKind): boolean => kind === 'script';",
  ].join('\n'),
  'packages/registry/src/domain/entries.ts': [
    "import type { WorkshopEntryKind } from '../../../domain/src/entry-content/kinds/index';",
    'export type Entry =',
    "  | { type: 'worldbook'; name: string }",
    "  | { type: 'character'; name: string }",
    "  | { type: 'regex'; pattern: string }",
    "  | { type: 'script'; code: string };",
    'export function label(entry: Entry): string {',
    "  if (entry.type === 'script') return entry.code;",
    '  // A chain is reported once: later comparisons narrow a subset of the kinds.',
    "  return entry.type === 'regex' ? entry.pattern : entry.name;",
    '}',
    "export const isText = (entry: Entry): boolean => 'regex' !== entry.type;",
    'export function rank(kind: WorkshopEntryKind): number {',
    '  switch (kind) {',
    "    case 'worldbook':",
    "    case 'character':",
    '      return 0;',
    '    default:',
    '      return 1;',
    '  }',
    '}',
    "export const isScript = <Kind extends WorkshopEntryKind>(kind: Kind): boolean => kind === 'script';",
    "export type ScriptEntry = Extract<Entry, { type: 'script' }>;",
    "export type TextKind = Exclude<WorkshopEntryKind, 'script'>;",
    'export type Labels = Readonly<Record<WorkshopEntryKind, string>>;',
    'export type Counts = { [Kind in WorkshopEntryKind]: number };',
    'export const sameKind = (left: Entry, right: Entry): boolean => left.type === right.type;',
    'export const optionalKind = (kind: WorkshopEntryKind | null): boolean => kind === null;',
  ].join('\n'),
  'packages/registry/src/domain/vocabularies.ts': [
    "type HelperNode = { type: 'script'; id: string } | { type: 'folder'; children: HelperNode[] };",
    "type CatalogKind = 'character' | 'item' | 'skill';",
    "type CardManifestEntry = { kind: 'worldbook'; uid: number } | { kind: 'character'; uid: number } | { kind: 'regex'; id: string };",
    "type HostCollection = 'regex' | 'script';",
    "type FrozenKind = 'worldbook' | 'character' | 'regex';",
    'export function helperScripts(nodes: HelperNode[]): string[] {',
    '  return nodes.flatMap((node) => {',
    '    switch (node.type) {',
    "      case 'script': return [node.id];",
    "      case 'folder': return helperScripts(node.children);",
    '    }',
    '  });',
    '}',
    "export const isHelperScript = (node: HelperNode): node is Extract<HelperNode, { type: 'script' }> => node.type === 'script';",
    "export const helperLabels: Record<HelperNode['type'], string> = { script: 'Script', folder: 'Folder' };",
    "export const isScriptElement = (element: Element): boolean => element.localName === 'script';",
    "export const isScriptTag = (name: keyof HTMLElementTagNameMap): boolean => name === 'script';",
    "export const isCharacter = (kind: CatalogKind): boolean => kind === 'character';",
    "export const isCardRegex = (entry: CardManifestEntry): boolean => entry.kind === 'regex';",
    "export type CardRegex = Extract<CardManifestEntry, { kind: 'regex' }>;",
    "export const cardLabels: Record<CardManifestEntry['kind'], string> = { worldbook: 'W', character: 'C', regex: 'R' };",
    "export const isScriptCollection = (collection: HostCollection): boolean => collection === 'script';",
    "export const isFrozenRegex = (kind: FrozenKind): boolean => kind === 'regex';",
    '// Catalogs that only spell kind names are no kind-keyed types.',
    "export type Paths = { worldbook: string; regex: string };",
    "export const directories = { worldbook: 'worldbooks', character: 'characters', regex: 'regex', script: 'scripts' };",
  ].join('\n'),
  'packages/previewer/src/domain/behavior.ts': [
    "import type { WorkshopEntryKind } from '../../../domain/src/entry-content/kinds/index';",
    "export const isInstallable = (kind: WorkshopEntryKind): boolean => kind !== 'character';",
  ].join('\n'),
};

describe('entry-kind-narrowing', () => {
  let directory: string;
  let results: Record<string, Array<{ line: number; messageId?: string; message: string }>>;

  beforeAll(async () => {
    // Module resolution reports real paths, so the project root must be one too.
    directory = realpathSync(mkdtempSync(join(tmpdir(), 'daoyuan-entry-kinds-')));
    for (const [file, code] of Object.entries(files)) {
      mkdirSync(dirname(join(directory, file)), { recursive: true });
      writeFileSync(join(directory, file), code);
    }
    const plugin = createModuleBoundaryPlugin({
      projectRoot: directory,
      // Previewer domain joins the kind-behavior family as a registered member.
      config: {
        ...moduleBoundaryConfig,
        allowedEntryFamilies: moduleBoundaryConfig.allowedEntryFamilies.map((family) => (
          family.id === 'entry-kind-behavior'
            ? { ...family, sourceIds: [...family.sourceIds, 'previewer.domain'] }
            : family
        )),
      },
      resolver: createProjectModuleResolver(process.cwd(), 'tsconfig.json'),
    });
    const eslint = new ESLint({
      cwd: directory,
      overrideConfigFile: true,
      overrideConfig: [{
        files: ['**/*.ts'],
        languageOptions: {
          parser: tseslint.parser,
          parserOptions: { projectService: true, tsconfigRootDir: directory },
        },
        plugins: { 'daoyuan-boundaries': plugin },
        rules: { 'daoyuan-boundaries/entry-kind-narrowing': 'error' },
      }],
    });
    results = Object.fromEntries((await eslint.lintFiles(['packages'])).map((result) => [
      relative(directory, result.filePath),
      result.messages,
    ]));
  }, 120_000);

  afterAll(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('reports narrowing and kind-keyed types over the live entry-kind vocabulary', () => {
    expect(results['packages/registry/src/domain/entries.ts']?.map(({ line, messageId }) => [line, messageId]))
      .toEqual([
        [8, 'narrowing'],
        [12, 'narrowing'],
        [15, 'narrowing'],
        [16, 'narrowing'],
        [22, 'narrowing'],
        [23, 'narrowing'],
        [24, 'narrowing'],
        [25, 'kindKeyed'],
        [26, 'kindKeyed'],
      ]);
    expect(results['packages/registry/src/domain/entries.ts']?.[0]?.message).toContain(kinds);
  });

  it('ignores other vocabularies, frozen subsets and spelled catalogs', () => {
    expect(results['packages/registry/src/domain/vocabularies.ts']).toEqual([]);
  });

  it('leaves the entry-content owner and kind-behavior areas alone', () => {
    expect(results['packages/domain/src/entry-content/facts/index.ts']).toEqual([]);
    expect(results['packages/previewer/src/domain/behavior.ts']).toEqual([]);
  });
});
