import ts from 'typescript';
import { decodeSourceRegexScripts } from '@daoyuan/catalog-data/source-json';
import { OPENING_POOL_NAMES, openingSourceDataSchema, type OpeningSourceData } from '@daoyuan/catalog-data/opening/contracts';

/** Build/test-only literal extraction. Never evaluate source-card JavaScript. */
function readLiteral(node: ts.Expression): unknown {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (ts.isArrayLiteralExpression(node)) return node.elements.map((element) => readLiteral(element));
  if (ts.isObjectLiteralExpression(node)) return Object.fromEntries(node.properties.map((property) => {
    if (!ts.isPropertyAssignment(property) || !property.name || !(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))) throw new Error('原版数据含非字面量属性');
    return [property.name.text, readLiteral(property.initializer)];
  }));
  throw new Error('原版数据含不可提取的表达式');
}

export function extractOpeningSourceData(source: unknown): OpeningSourceData {
  const creators = decodeSourceRegexScripts(source).filter((regex) => regex.scriptName === '开局创造人物2');
  if (creators.length !== 1 || !creators[0]?.replaceString) throw new Error('原版开局创建器不唯一或缺失');
  const html = creators[0].replaceString;
  const data: Record<string, unknown> = {};
  for (const name of [...OPENING_POOL_NAMES, 'spiritRootConfig']) {
    const marker = `const ${name} =`;
    const start = html.indexOf(marker);
    if (start < 0 || html.indexOf(marker, start + marker.length) >= 0) throw new Error(`原版数据声明不唯一：${name}`);
    const script = ts.createSourceFile('opening-source.js', html.slice(start), ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
    const statement = script.statements[0];
    if (!statement || !ts.isVariableStatement(statement)) throw new Error(`原版数据声明不可解析：${name}`);
    const initializer = statement.declarationList.declarations[0]?.initializer;
    if (!initializer) throw new Error(`原版数据缺少初始值：${name}`);
    data[name] = readLiteral(initializer);
  }
  return openingSourceDataSchema.parse(data);
}
