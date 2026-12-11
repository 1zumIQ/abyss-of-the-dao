import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { renderStagedDefinitions, stagedDefinitions, unregisteredVersions } from './testing/staged-definitions';

// A series past the newest real one, so staging never duplicates a real registration.
const { series } = unregisteredVersions();

const PROJECT_ROOT = path.resolve(import.meta.dirname, '../../../..');
const WIKI_ROOT = path.join(PROJECT_ROOT, 'apps/wiki');
// The Wiki app reaches the generated loader maps only through Data's server
// entry, which its own program does not include; Data's program does.
const DATA_ROOT = path.join(PROJECT_ROOT, 'packages/data');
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

    const [wiki, data] = [WIKI_ROOT, DATA_ROOT].map((root) => compileProjectWithOverrides(root, overrides));
    expect(formatDiagnostics([...wiki!.diagnostics, ...data!.diagnostics])).toEqual([]);
    // Each staged file is checked where hand-written sources consume it.
    for (const staged of overrides.keys()) {
      const consumers = [wiki!, data!].flatMap((program) => [...program.consumers.get(staged) ?? []]);
      expect(consumers.some((file) => !overrides.has(file) && !file.includes('/generated/')), staged).toBe(true);
    }
    expect([...wiki!.consumers.get(REGISTRY_PATH) ?? []].some((file) => file.startsWith(`${WIKI_ROOT}/src/`)))
      .toBe(true);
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

type CompileResult = Readonly<{
  diagnostics: readonly ts.Diagnostic[];
  /** Each staged file and every program file that imports it, directly or not. */
  consumers: ReadonlyMap<string, ReadonlySet<string>>;
}>;

/**
 * Builds a project's whole program with the staged files and type-checks
 * every file that imports a staged file, directly or transitively, with the
 * program's option and global diagnostics. A file outside that closure cannot
 * observe the staged sources, which are modules without global declarations,
 * so its diagnostics are the unstaged ones the project's typecheck gate
 * already reports.
 */
function compileProjectWithOverrides(projectRoot: string, overrides: ReadonlyMap<string, string>): CompileResult {
  const configPath = path.join(projectRoot, 'tsconfig.json');
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  if (config.error) return { diagnostics: [config.error], consumers: new Map() };

  const parsed = ts.parseJsonConfigFileContent(
    config.config,
    ts.sys,
    projectRoot,
    undefined,
    configPath,
  );
  if (parsed.errors.length > 0) return { diagnostics: parsed.errors, consumers: new Map() };

  const host = ts.createCompilerHost(parsed.options);
  const readFile = host.readFile.bind(host);
  host.readFile = (filename) => overrides.get(path.resolve(filename)) ?? readFile(filename);

  const program = ts.createProgram(parsed.fileNames, parsed.options, host);
  const importers = importersByFile(program, host);
  const consumers = new Map<string, ReadonlySet<string>>();
  for (const staged of overrides.keys()) {
    const sourceFile = program.getSourceFile(staged);
    if (!sourceFile) continue;
    if (!ts.isExternalModule(sourceFile) || declaresGlobals(sourceFile)) {
      throw new Error(`${staged} must be a module without global declarations.`);
    }
    consumers.set(staged, transitiveImporters(staged, importers));
  }
  const checked = new Set([...consumers.values()].flatMap((files) => [...files]));
  const diagnostics = [
    ...program.getConfigFileParsingDiagnostics(),
    ...program.getOptionsDiagnostics(),
  ];
  for (const sourceFile of program.getSourceFiles()) {
    if (!checked.has(path.resolve(sourceFile.fileName))) continue;
    diagnostics.push(
      ...program.getSyntacticDiagnostics(sourceFile),
      ...program.getSemanticDiagnostics(sourceFile),
      ...(parsed.options.declaration ? program.getDeclarationDiagnostics(sourceFile) : []),
    );
  }
  diagnostics.push(...program.getGlobalDiagnostics());
  return { diagnostics, consumers };
}

/** The program files each file is imported by, through any module reference. */
function importersByFile(program: ts.Program, host: ts.CompilerHost): ReadonlyMap<string, ReadonlySet<string>> {
  const options = program.getCompilerOptions();
  const cache = ts.createModuleResolutionCache(host.getCurrentDirectory(), host.getCanonicalFileName, options);
  const importers = new Map<string, Set<string>>();
  for (const sourceFile of program.getSourceFiles()) {
    // Workspace packages resolve through node_modules links to their sources;
    // installed packages cannot import this repository's files.
    const importer = path.resolve(sourceFile.fileName);
    if (importer.split(path.sep).includes('node_modules')) continue;
    for (const specifier of moduleReferences(sourceFile)) {
      const resolved = ts.resolveModuleName(
        specifier.text,
        sourceFile.fileName,
        options,
        host,
        cache,
        undefined,
        program.getModeForUsageLocation(sourceFile, specifier),
      ).resolvedModule?.resolvedFileName;
      if (resolved === undefined) continue;
      const target = path.resolve(resolved);
      if (!importers.has(target)) importers.set(target, new Set());
      importers.get(target)!.add(importer);
    }
  }
  return importers;
}

/** Imports, re-exports, `import()` calls and types, `import =` and module augmentations. */
function moduleReferences(sourceFile: ts.SourceFile): ts.StringLiteralLike[] {
  const references: ts.StringLiteralLike[] = [];
  const visit = (node: ts.Node): void => {
    let specifier: ts.Node | undefined;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) specifier = node.moduleSpecifier;
    else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      specifier = node.moduleReference.expression;
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      specifier = node.arguments[0];
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      specifier = node.argument.literal;
    } else if (ts.isModuleDeclaration(node) && ts.isStringLiteral(node.name)) {
      specifier = node.name;
    }
    if (specifier !== undefined && ts.isStringLiteralLike(specifier)) references.push(specifier);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return references;
}

function declaresGlobals(sourceFile: ts.SourceFile): boolean {
  const visit = (node: ts.Node): boolean => (
    (ts.isModuleDeclaration(node) && (node.flags & ts.NodeFlags.GlobalAugmentation) !== 0)
    || ts.forEachChild(node, visit) === true
  );
  return visit(sourceFile);
}

function transitiveImporters(file: string, importers: ReadonlyMap<string, ReadonlySet<string>>): ReadonlySet<string> {
  const reached = new Set<string>();
  const pending = [file];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (reached.has(next)) continue;
    reached.add(next);
    pending.push(...(importers.get(next) ?? []));
  }
  return reached;
}

function formatDiagnostics(diagnostics: readonly ts.Diagnostic[]): string[] {
  return diagnostics.map((diagnostic) => {
    const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
    if (!diagnostic.file || diagnostic.start === undefined) return message;

    const position = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
    return `${path.relative(PROJECT_ROOT, diagnostic.file.fileName)}:${position.line + 1}:${position.character + 1} ${message}`;
  });
}
