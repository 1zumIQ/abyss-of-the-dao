import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { loadWorkspaceFrozenFixtures, workspaceFrozenFixtureFile } from '../frozen-fixtures/workspaces.ts';

/**
 * Versioned-codec ownership inventory (schema-evolution.md §7). Each workspace
 * registers its codec owners and their lineages in its `frozen-fixtures.ts`;
 * actual historical bytes are decoded by the owner tests. A helper import or a
 * variable name cannot prove compatibility.
 */

const root = process.cwd();
const FACTORY_OWNER = 'packages/schema/src/versioned-envelope.ts';
/** Factories whose codecs carry a persisted-reader lifecycle. */
const VERSIONED_CODEC_FACTORIES = new Set([
  'createSingleVersionEnvelopeCodec',
  'createVersionedEnvelopeCodec',
  'createVersionedMessageCodec',
]);

function declaresVersionedCodec(file: string): boolean {
  const text = readFileSync(file, 'utf8');
  // Escaped module specifiers are decoded by the TypeScript parser.
  if (!text.includes('@daoyuan/schema/versioned-envelope') && !text.includes('\\')) return false;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const factories = new Set<string>();
  const namespaces = new Set<string>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)
      || !ts.isStringLiteral(statement.moduleSpecifier)
      || statement.moduleSpecifier.text !== '@daoyuan/schema/versioned-envelope'
      || statement.importClause?.isTypeOnly) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text);
    if (bindings && ts.isNamedImports(bindings)) {
      for (const binding of bindings.elements) {
        if (VERSIONED_CODEC_FACTORIES.has((binding.propertyName ?? binding.name).text)) {
          factories.add(binding.name.text);
        }
      }
    }
  }
  let found = false;
  function visit(node: ts.Node): void {
    if (found) return;
    if (ts.isCallExpression(node)) {
      const expression = node.expression;
      found = ts.isIdentifier(expression)
        ? factories.has(expression.text)
        : ts.isPropertyAccessExpression(expression)
          && ts.isIdentifier(expression.expression)
          && namespaces.has(expression.expression.text)
          && VERSIONED_CODEC_FACTORIES.has(expression.name.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return found;
}

function walkProductionFiles(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return walkProductionFiles(path);
    if (!/\.(ts|tsx)$/.test(entry.name)) return [];
    if (/\.test\.(ts|tsx)$/.test(entry.name)) return [];
    return [path];
  });
}

function scannedCodecFiles(): string[] {
  return ['apps', 'packages'].flatMap((workspace) => readdirSync(
    join(root, workspace),
    { withFileTypes: true },
  )
    .filter((entry) => entry.isDirectory())
    .flatMap(({ name }) => ['src', 'tooling', 'app'].map((leaf) => join(root, workspace, name, leaf)))
    .flatMap(walkProductionFiles))
    .map((path) => path.slice(root.length + 1))
    .filter((path) => path !== FACTORY_OWNER)
    .filter((path) => declaresVersionedCodec(join(root, path)))
    .sort();
}

/** Every workspace's registered codec owners, from its `frozen-fixtures.ts`. */
const registrations = (await loadWorkspaceFrozenFixtures(root)).map(({ dir, fixtures }) => ({
  dir,
  paths: [...Object.keys(fixtures.codecs ?? {}), ...Object.keys(fixtures.sameBuildExceptions ?? {})],
}));

describe('versioned codec ownership inventory', () => {
  const scanned = new Set(scannedCodecFiles());
  const registered = new Set(registrations.flatMap(({ paths }) => paths));

  it('registers every production file declaring a versioned codec', () => {
    const unregistered = [...scanned]
      .filter((path) => !registered.has(path));
    expect(unregistered).toEqual([]);
  });

  it('does not register files that no longer declare a versioned codec', () => {
    const stale = [...registered]
      .filter((path) => !scanned.has(path));
    expect(stale).toEqual([]);
  });

  it('registers each codec once, in the workspace that owns it', () => {
    const declared = registrations.flatMap(({ dir, paths }) => paths.map((path) => ({ dir, path })));
    expect(declared
      .filter(({ dir, path }) => !path.startsWith(`${dir}/`))
      .map(({ dir, path }) => `${dir}/${workspaceFrozenFixtureFile} registers ${path}`)).toEqual([]);
    expect(declared
      .filter(({ path }, index) => declared.findIndex((other) => other.path === path) !== index)
      .map(({ path }) => path)).toEqual([]);
    expect(registrations
      .filter(({ paths }) => paths.length === 0)
      .map(({ dir }) => `${dir}/${workspaceFrozenFixtureFile}`)).toEqual([]);
  });
});
