import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import ts from 'typescript';
import * as z from 'zod';

import { readWranglerSource } from '@daoyuan/workers-builds/wrangler-source';

const classBindingSchema = z.looseObject({
  class_name: z.string(),
  /** A class of another Worker. */
  script_name: z.string().optional(),
});
const environmentSchema = z.looseObject({
  durable_objects: z.looseObject({ bindings: z.array(classBindingSchema).optional() }).optional(),
  workflows: z.array(classBindingSchema).optional(),
  containers: z.array(z.looseObject({ class_name: z.string() })).optional(),
  exports: z.record(z.string(), z.looseObject({ type: z.string(), state: z.string().optional() })).optional(),
});
const configSchema = environmentSchema.extend({
  main: z.string(),
  env: z.record(z.string(), environmentSchema).optional(),
});
type WranglerEnvironment = z.infer<typeof environmentSchema>;

/** Declared exports in these states name classes the Worker no longer exports. */
const retiredExportStates = new Set(['deleted', 'renamed', 'transferred']);

/**
 * Compares a Worker's Wrangler configuration with its entry module, so a
 * class renamed, added or removed on one side fails before deployment: every
 * Durable Object, Workflow and container class and every declared export an
 * environment names must be exported, and every class the entry exports must
 * be bound in every environment, unless the Worker reaches it only through its
 * own `ctx.exports`. Durable Object, Workflow and container bindings are not
 * inherited, so each environment is checked on its own. `buildEntryCode` is
 * code the build appends to the entry, such as a framework adapter's
 * re-exports. Returns one message per mismatch.
 */
export function findWorkerClassMismatches(
  projectRoot: string,
  { buildEntryCode = '' }: { buildEntryCode?: string } = {},
): string[] {
  const config = configSchema.parse(readWranglerSource(projectRoot));
  const exported = exportedNames(config.main, readFileSync(resolve(projectRoot, config.main), 'utf8'));
  const built = exportedNames('build entry code', buildEntryCode);
  const loopback = loopbackEntrypoints(join(projectRoot, 'src'));
  const environments: [string, WranglerEnvironment][] = [
    ['top level', config],
    ...Object.entries(config.env ?? {}).map(([name, environment]): [string, WranglerEnvironment] => [
      `env.${name}`,
      // Declared exports are inherited.
      { ...environment, exports: environment.exports ?? config.exports },
    ]),
  ];

  const mismatches: string[] = [];
  for (const [label, environment] of environments) {
    const bound = boundClasses(environment);
    for (const [className, field] of bound) {
      if (!exported.has(className) && !built.has(className)) {
        mismatches.push(`wrangler.jsonc ${label} ${field} names ${className}, which ${config.main} does not export.`);
      }
    }
    for (const name of exported) {
      if (name !== 'default' && !bound.has(name) && !loopback.has(name)) {
        mismatches.push(`${config.main} exports ${name}, which wrangler.jsonc ${label} does not bind.`);
      }
    }
  }
  return mismatches;
}

function boundClasses(environment: WranglerEnvironment): Map<string, string> {
  const bound = new Map<string, string>();
  for (const { class_name, script_name } of environment.durable_objects?.bindings ?? []) {
    if (script_name === undefined) bound.set(class_name, 'durable_objects');
  }
  for (const { class_name, script_name } of environment.workflows ?? []) {
    if (script_name === undefined) bound.set(class_name, 'workflows');
  }
  for (const { class_name } of environment.containers ?? []) bound.set(class_name, 'containers');
  for (const [name, { state }] of Object.entries(environment.exports ?? {})) {
    if (name !== 'default' && !retiredExportStates.has(state ?? '')) bound.set(name, 'exports');
  }
  return bound;
}

/** The value export names of a module, `default` included. */
function exportedNames(fileName: string, code: string): Set<string> {
  const source = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
  const names = new Set<string>();
  const exportedModifiers = (node: ts.Node) => (ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined)
    ?.map(({ kind }) => kind) ?? [];
  for (const statement of source.statements) {
    if (ts.isExportDeclaration(statement)) {
      if (statement.isTypeOnly) continue;
      if (!statement.exportClause || !ts.isNamedExports(statement.exportClause)) {
        throw new Error(`${fileName} re-exports a whole module; name its Worker exports.`);
      }
      for (const element of statement.exportClause.elements) {
        if (!element.isTypeOnly) names.add(element.name.text);
      }
    } else if (ts.isExportAssignment(statement)) {
      names.add('default');
    } else if (exportedModifiers(statement).includes(ts.SyntaxKind.ExportKeyword)) {
      if (exportedModifiers(statement).includes(ts.SyntaxKind.DefaultKeyword)) {
        names.add('default');
      } else if (ts.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) {
          if (ts.isIdentifier(declaration.name)) names.add(declaration.name.text);
        }
      } else if ((ts.isClassDeclaration(statement) || ts.isFunctionDeclaration(statement)) && statement.name) {
        names.add(statement.name.text);
      }
    }
  }
  return names;
}

/** Entrypoints the Worker's own sources reach through `ctx.exports`. */
function loopbackEntrypoints(sourceRoot: string): Set<string> {
  const names = new Set<string>();
  for (const entry of readdirSync(sourceRoot, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/\.tsx?$/u.test(entry.name) || /\.(?:test|spec)\.tsx?$/u.test(entry.name)) continue;
    const code = readFileSync(join(entry.parentPath, entry.name), 'utf8');
    for (const [, name] of code.matchAll(/\.exports\.([A-Z][\w$]*)/gu)) names.add(name!);
  }
  return names;
}
