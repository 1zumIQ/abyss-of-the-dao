import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { renderStagedDefinitions, stagedDefinitions, unregisteredVersions } from './testing/staged-definitions';

// A series past the newest real one, so staging never duplicates a real registration.
const { series } = unregisteredVersions();

const PROJECT_ROOT = path.resolve(import.meta.dirname, '../../../..');
const WIKI_ROOT = path.join(PROJECT_ROOT, 'apps/wiki');
const REGISTRY_PATH = path.join(
  PROJECT_ROOT,
  'packages/content/src/versioning/definitions.ts',
);
const GENERATED_INDEX_MANIFEST_PATH = path.join(
  PROJECT_ROOT,
  'packages/data/generated/catalog/index-manifest.ts',
);
const GENERATED_MANIFEST_PATH = path.join(
  PROJECT_ROOT,
  'packages/data/generated/catalog/manifest.ts',
);
const GENERATED_SEARCH_REVISIONS_PATH = path.join(
  PROJECT_ROOT,
  'packages/data/generated/catalog/search-revisions.ts',
);

const GENERATED_INDEX_MAPS = ['datasetIndexLoaders'] as const;
const GENERATED_DATASET_MAPS = [
  'datasetCharacterLoaders',
  'datasetLoreIndexLoaders',
  'datasetLoreLoaders',
  'datasetFortuneIndexLoaders',
  'termSummaryLoaders',
] as const;

describe('staged Catalog version compile contract', () => {
  it('keeps the existing app compiling when Registry gains an unpublished version', () => {
    const overrides = new Map<string, string>([
      [REGISTRY_PATH, stageRegistry(read(REGISTRY_PATH))],
      [
        GENERATED_INDEX_MANIFEST_PATH,
        cloneGeneratedVersionEntries(
          read(GENERATED_INDEX_MANIFEST_PATH),
          GENERATED_INDEX_MANIFEST_PATH,
          GENERATED_INDEX_MAPS,
        ),
      ],
      [
        GENERATED_MANIFEST_PATH,
        cloneGeneratedVersionEntries(
          read(GENERATED_MANIFEST_PATH),
          GENERATED_MANIFEST_PATH,
          GENERATED_DATASET_MAPS,
        ),
      ],
      [
        GENERATED_SEARCH_REVISIONS_PATH,
        cloneGeneratedVersionEntries(
          read(GENERATED_SEARCH_REVISIONS_PATH),
          GENERATED_SEARCH_REVISIONS_PATH,
          ['catalogSearchRevisions'],
        ),
      ],
    ]);

    const diagnostics = compileAppWithOverrides(overrides);
    expect(formatDiagnostics(diagnostics)).toEqual([]);
    // The full-app TypeScript program must stay within budget even when a
    // second parallel turbo test run shares the machine.
  }, 120_000);
});

function read(pathname: string): string {
  return fs.readFileSync(pathname, 'utf8');
}

function stageRegistry(source: string): string {
  const definitions = stagedDefinitions();
  definitions.catalog.push({ key: series.key, label: series.label, coreVersion: series.coreVersion });
  definitions.cards.push({
    coreVersion: series.coreVersion, catalogVersion: series.key, formalName: `《道渊》v${series.label}`, aliases: [],
    manifest: false, characterPools: false, opening: false,
  });
  return renderStagedDefinitions(source, definitions);
}

function cloneGeneratedVersionEntries(
  source: string,
  pathname: string,
  declarationNames: readonly string[],
): string {
  const sourceFile = ts.createSourceFile(
    pathname,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const pending = new Set(declarationNames);
  const insertions: Array<{ index: number; text: string }> = [];

  for (const statement of sourceFile.statements) {
    if (!ts.isVariableStatement(statement)) continue;

    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || !pending.has(declaration.name.text)) continue;
      if (!declaration.initializer || !ts.isObjectLiteralExpression(declaration.initializer)) {
        throw new Error(`${declaration.name.text} must be an object literal in ${pathname}.`);
      }

      const v53 = declaration.initializer.properties.find((property) => (
        propertyName(property.name) === 'v53'
      ));
      if (!v53) {
        throw new Error(`${declaration.name.text} has no v53 projection to stage.`);
      }

      const stagedProperty = v53.getText(sourceFile).replace(/^v53(?=\s*:)/, series.key);
      insertions.push({
        index: declaration.initializer.end - 1,
        text: `  ${stagedProperty},\n`,
      });
      pending.delete(declaration.name.text);
    }
  }

  if (pending.size > 0) {
    throw new Error(`Missing generated projections in ${pathname}: ${[...pending].join(', ')}`);
  }

  return insertions
    .sort((left, right) => right.index - left.index)
    .reduce(
      (result, insertion) => (
        result.slice(0, insertion.index) + insertion.text + result.slice(insertion.index)
      ),
      source,
    );
}

function propertyName(name: ts.PropertyName | undefined): string | undefined {
  if (!name) return undefined;
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
    return name.text;
  }
  return undefined;
}

function compileAppWithOverrides(overrides: ReadonlyMap<string, string>): readonly ts.Diagnostic[] {
  const configPath = path.join(WIKI_ROOT, 'tsconfig.json');
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  if (config.error) return [config.error];

  const parsed = ts.parseJsonConfigFileContent(
    config.config,
    ts.sys,
    WIKI_ROOT,
    undefined,
    configPath,
  );
  if (parsed.errors.length > 0) return parsed.errors;

  const host = ts.createCompilerHost(parsed.options);
  const readFile = host.readFile.bind(host);
  host.readFile = (filename) => overrides.get(path.resolve(filename)) ?? readFile(filename);

  const program = ts.createProgram(parsed.fileNames, parsed.options, host);
  return ts.getPreEmitDiagnostics(program);
}

function formatDiagnostics(diagnostics: readonly ts.Diagnostic[]): string[] {
  return diagnostics.map((diagnostic) => {
    const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
    if (!diagnostic.file || diagnostic.start === undefined) return message;

    const position = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
    return `${path.relative(PROJECT_ROOT, diagnostic.file.fileName)}:${position.line + 1}:${position.character + 1} ${message}`;
  });
}
