import { readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, relative, resolve } from 'node:path';

import {
  createSourceFile,
  isImportDeclaration,
  isNamedImports,
  isStringLiteral,
  ScriptKind,
  ScriptTarget,
} from 'typescript';
import { describe, expect, it } from 'vitest';

const repositoryRoot = process.cwd();
const workshopAppRoot = resolve(
  repositoryRoot,
  'apps/workshop/src/app',
);

function collectFiles(
  directory: string,
  matches: (fileName: string) => boolean,
): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) return collectFiles(path, matches);
    return entry.isFile() && matches(path) ? [path] : [];
  });
}

function directRouteImports(testFile: string): readonly string[] {
  const source = createSourceFile(
    testFile,
    readFileSync(testFile, 'utf8'),
    ScriptTarget.Latest,
    true,
    testFile.endsWith('.tsx') ? ScriptKind.TSX : ScriptKind.TS,
  );

  return source.statements.flatMap((statement) => {
    const importClause = isImportDeclaration(statement)
      ? statement.importClause
      : undefined;
    if (
      !isImportDeclaration(statement)
      || importClause === undefined
      || importClause.isTypeOnly
      || !isStringLiteral(statement.moduleSpecifier)
    ) {
      return [];
    }
    const hasValueBinding = importClause.name !== undefined
      || (
        importClause.namedBindings !== undefined
        && (
          !isNamedImports(importClause.namedBindings)
          || importClause.namedBindings.elements.some((element) => !element.isTypeOnly)
        )
      );
    if (!hasValueBinding) return [];

    const specifier = statement.moduleSpecifier.text;
    if (!specifier.startsWith('.')) return [];

    const importedFile = resolve(
      dirname(testFile),
      specifier.endsWith('.ts') ? specifier : `${specifier}.ts`,
    );
    return basename(importedFile) === 'route.ts' ? [importedFile] : [];
  });
}

describe('Workshop Route Handler test ownership', () => {
  it('keeps App Router adapters off mixed server root barrels', () => {
    const sourceFiles = collectFiles(
      workshopAppRoot,
      (fileName) => (
        /\.[cm]?[jt]sx?$/u.test(fileName)
        && !/\.test\.[jt]sx?$/u.test(fileName)
      ),
    );
    const violations = sourceFiles.flatMap((fileName) => {
      const source = createSourceFile(
        fileName,
        readFileSync(fileName, 'utf8'),
        ScriptTarget.Latest,
        true,
        fileName.endsWith('.tsx') ? ScriptKind.TSX : ScriptKind.TS,
      );
      return source.statements.flatMap((statement) => {
        if (
          !isImportDeclaration(statement)
          || !isStringLiteral(statement.moduleSpecifier)
        ) return [];
        const specifier = statement.moduleSpecifier.text;
        return /^@\/(?:modules|platform)\/[^/]+\/server$/u.test(specifier)
          ? [`${relative(repositoryRoot, fileName)} -> ${specifier}`]
          : [];
      });
    }).sort();

    expect(violations).toEqual([]);
  });

  it('requires every route adapter to have a direct owning test import', () => {
    const routeFiles = collectFiles(
      workshopAppRoot,
      (fileName) => basename(fileName) === 'route.ts',
    );
    const testFiles = collectFiles(
      workshopAppRoot,
      (fileName) => /\.test\.tsx?$/u.test(fileName),
    );
    const ownedRoutes = new Set(testFiles.flatMap(directRouteImports));
    const missingRoutes = routeFiles
      .filter((routeFile) => !ownedRoutes.has(routeFile))
      .map((routeFile) => relative(repositoryRoot, routeFile))
      .sort();

    expect(
      missingRoutes,
      'Every Workshop route.ts must be imported directly by an app-owned test',
    ).toEqual([]);
  });
});
