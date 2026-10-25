import ts from 'typescript';
import { VERSION_DEFINITIONS } from '@daoyuan/content/versioning/cards';
import { versionDefinitionsSchema } from '@daoyuan/data/version-definitions';

export function stagedDefinitions() {
  return versionDefinitionsSchema.parse(VERSION_DEFINITIONS);
}

/** Replace only the authoring data, retaining the production declarations and literal types. */
export function renderStagedDefinitions(source: string, input: unknown): string {
  const definitions = versionDefinitionsSchema.parse(input);
  const sourceFile = ts.createSourceFile('definitions.ts', source, ts.ScriptTarget.Latest, true);
  for (const statement of sourceFile.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.name.text !== 'VERSION_DEFINITIONS') continue;
      let value = declaration.initializer;
      while (value && (ts.isAsExpression(value) || ts.isSatisfiesExpression(value))) value = value.expression;
      if (!value || !ts.isObjectLiteralExpression(value)) throw new Error('Missing version definitions data');
      return source.slice(0, value.getStart(sourceFile))
        + JSON.stringify(definitions, null, 2)
        + source.slice(value.end);
    }
  }
  throw new Error('Missing version definitions declaration');
}
