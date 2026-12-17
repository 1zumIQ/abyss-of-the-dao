import { decodeSourceRegexScripts, readSourceLiteral } from '@daoyuan/data/source-json';
import { openingSourceDataSchema, type OpeningSourceData } from '@daoyuan/card-data/opening/contracts';

export function extractOpeningSourceData(source: unknown): OpeningSourceData {
  const creators = decodeSourceRegexScripts(source).filter((regex) => regex.scriptName === '开局创造人物2');
  if (creators.length !== 1 || !creators[0]?.replaceString) throw new Error('The source opening creator is missing or not unique');
  const html = creators[0].replaceString;
  const data: Record<string, unknown> = {};
  for (const name of openingSourceDataSchema.keyof().options) {
    const marker = `const ${name} =`;
    const start = html.indexOf(marker);
    if (start < 0 || html.indexOf(marker, start + marker.length) >= 0) throw new Error(`Source data declaration is missing or not unique: ${name}`);
    data[name] = readSourceLiteral(html, start + marker.length);
  }
  return openingSourceDataSchema.parse(data);
}
