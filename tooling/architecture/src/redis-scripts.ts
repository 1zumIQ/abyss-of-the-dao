import ts from 'typescript';
import { buildRedisScriptModule } from '../../../apps/wiki/tooling/applause/generate-redis-scripts';
import { compareCodeUnits, sha256, toJsonValue, type JsonValue } from './shared';

const EXPORT_TO_LOGICAL_KEY = {
  APPLAUSE_WRITE_SCRIPT_SOURCE: 'applause:write',
  APPLAUSE_QUOTA_SCRIPT_SOURCE: 'applause:quota',
  LEGACY_THREE_KEY_APPLAUSE_WRITE_SCRIPT_SOURCE: 'fixture:legacy-three-key-write',
} as const;

export function extractRedisScriptsBaseline(): JsonValue {
  const generatedModule = buildRedisScriptModule();
  const sourceFile = ts.createSourceFile(
    'script-sources.ts',
    generatedModule,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const scripts: Array<{ logicalKey: string; byteLength: number; sha256: string }> = [];

  for (const statement of sourceFile.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || !declaration.initializer) continue;
      const logicalKey = EXPORT_TO_LOGICAL_KEY[
        declaration.name.text as keyof typeof EXPORT_TO_LOGICAL_KEY
      ];
      if (!logicalKey || !ts.isStringLiteralLike(declaration.initializer)) continue;
      const source = declaration.initializer.text;
      scripts.push({
        logicalKey,
        byteLength: Buffer.byteLength(source, 'utf8'),
        sha256: sha256(Buffer.from(source, 'utf8')),
      });
    }
  }

  if (scripts.length !== Object.keys(EXPORT_TO_LOGICAL_KEY).length) {
    throw new Error('Unable to extract every rendered Redis Lua source from the generator.');
  }

  scripts.sort((left, right) => compareCodeUnits(left.logicalKey, right.logicalKey));
  return toJsonValue({
    schemaVersion: 1,
    algorithm: 'sha256',
    encoding: 'utf8',
    normalization: 'none; rendered Lua bytes are hashed exactly',
    scripts,
  });
}
