import { readFileSync, readdirSync } from 'node:fs';
import { relative, resolve } from 'node:path';

import {
  createSourceFile,
  isImportDeclaration,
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

describe('Workshop Route Handler imports', () => {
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
});
