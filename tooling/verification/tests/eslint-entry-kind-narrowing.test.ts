import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';

import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { moduleBoundaryConfig } from '../module-boundaries/config';
import { createModuleBoundaryPlugin } from '../module-boundaries/eslint-plugin.mjs';
import { createProjectModuleResolver } from '@daoyuan/build-analysis/module-resolver';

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
  'packages/domain/src/entry-content/index.ts': [
    'export type WorkshopEntry =',
    "  | { type: 'worldbook'; name: string }",
    "  | { type: 'character'; name: string }",
    "  | { type: 'regex'; pattern: string }",
    "  | { type: 'script'; code: string };",
  ].join('\n'),
  'packages/domain/src/entry-content/facts/index.ts': [
    "import type { WorkshopEntryKind } from '../kinds/index';",
    "export const isScript = (kind: WorkshopEntryKind): boolean => kind === 'script';",
  ].join('\n'),
  'packages/registry/src/domain/entries.ts': [
    "import type { WorkshopEntryKind } from '../../../domain/src/entry-content/kinds/index';",
    "import type { WorkshopEntry as Entry } from '../../../domain/src/entry-content/index';",
    'export function label(entry: Entry): string {',
    "  if (entry.type === 'script') return entry.code;",
    '  // Every link of a chain is reported, though it sees a narrowed subset.',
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
    'export function order({ type }: Entry): number {',
    "  if (type === 'worldbook') return 0;",
    "  else if (type === 'character') return 1;",
    "  else if (type === 'regex') return 2;",
    '  return 3;',
    '}',
    'export function size(kind: WorkshopEntryKind): number {',
    "  if (kind === 'script') return 0;",
    '  const narrowed = kind;',
    "  return narrowed === 'regex' ? 1 : 2;",
    '}',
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
  // Host-ABI unions that list the same kinds: declared outside the owner.
  'packages/domain/src/tavern/contracts.ts': [
    'export type LedgerEntry =',
    "  | { kind: 'worldbook'; uid: number }",
    "  | { kind: 'character'; uid: number }",
    "  | { kind: 'regex'; id: string }",
    "  | { kind: 'script'; id: string };",
    "export type PlanKind = LedgerEntry['kind'];",
  ].join('\n'),
  'packages/tavern-runtime/src/controller/plan.ts': [
    "import type { LedgerEntry, PlanKind } from '../../../domain/src/tavern/contracts';",
    'export function ledgerId(entry: LedgerEntry): string | number {',
    "  if (entry.kind === 'script') return entry.id;",
    "  else if (entry.kind === 'regex') return entry.id;",
    '  return entry.uid;',
    '}',
    'export function rank(kind: PlanKind): number {',
    '  switch (kind) {',
    "    case 'script': return 1;",
    '    default: return 0;',
    '  }',
    '}',
    "export type ScriptLedgerEntry = Extract<LedgerEntry, { kind: 'script' }>;",
    'export type PlanLabels = Record<PlanKind, string>;',
    'export type PlanCounts = { [Kind in PlanKind]: number };',
  ].join('\n'),
  'packages/previewer/src/worker/ledger.ts': [
    "import type { LedgerEntry } from '../../../domain/src/tavern/contracts';",
    "export const isLedgerScript = ({ kind }: LedgerEntry): boolean => kind === 'script';",
    "type RestatedKind = 'worldbook' | 'character' | 'regex' | 'script';",
    "export const isRestatedScript = (kind: RestatedKind): boolean => kind === 'script';",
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
        [4, 'narrowing'],
        [6, 'narrowing'],
        [8, 'narrowing'],
        [11, 'narrowing'],
        [12, 'narrowing'],
        [18, 'narrowing'],
        [19, 'narrowing'],
        [20, 'narrowing'],
        [21, 'kindKeyed'],
        [22, 'kindKeyed'],
        [26, 'narrowing'],
        [27, 'narrowing'],
        [28, 'narrowing'],
        [32, 'narrowing'],
        [34, 'narrowing'],
      ]);
    expect(results['packages/registry/src/domain/entries.ts']?.[0]?.message).toContain(kinds);
  });

  it('ignores other vocabularies, frozen subsets and spelled catalogs', () => {
    expect(results['packages/registry/src/domain/vocabularies.ts']).toEqual([]);
  });

  it('decides by origin: host-ABI and restated unions of the same kinds never match', () => {
    expect(results['packages/tavern-runtime/src/controller/plan.ts']).toEqual([]);
    expect(results['packages/previewer/src/worker/ledger.ts']).toEqual([]);
  });

  it('leaves the entry-content owner and kind-behavior areas alone', () => {
    expect(results['packages/domain/src/entry-content/facts/index.ts']).toEqual([]);
    expect(results['packages/previewer/src/domain/behavior.ts']).toEqual([]);
  });
});
