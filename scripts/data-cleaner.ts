import vm from 'node:vm';
import {
  normalizeRealmTier,
  type CharacterData,
  type CharacterRecord,
  type Gender,
  type World,
} from '../src/domain/character';

interface RawEntry {
  id?: number;
  comment?: string;
  enabled?: boolean;
  keys?: string[];
  content?: string;
}

interface RawSource {
  data?: {
    character_book?: {
      entries?: RawEntry[];
    };
  };
}

type ImageMap = Record<string, string>;

const includeCommentPattern = /(人物详情|详细人物|人物详细|详情人物|仙界人物详情|妖族人物|详细人物设定)/;
const excludeCommentPattern = /(地点|势力|物品|灵宠|秘境|功法|境界|体系|规则|状态栏|战斗|时间|变量|内容控制|地图)/;
const labelNames = [
  '姓名',
  '名称',
  '身份',
  '职位',
  '地位',
  '性别',
  '境界',
  '种族',
  '外貌',
  '角色外观',
  '性格',
  '能力',
  '功法',
  '神通',
  '事迹',
];
const nonNameWords = /(身法|步|体|诀|经|法|剑|手镯|护身|钓竿|大帝|宗主|圣女|长老|掌教|阁主|夫人|大兄|少主|公主|王|帝)$/;

export function extractImageMapFromDeclaration(source: string, declarationName: string): ImageMap {
  const startToken = `const ${declarationName} =`;
  const declarationStart = source.indexOf(startToken);
  if (declarationStart === -1) {
    throw new Error(`Cannot find const ${declarationName}`);
  }

  const objectStart = source.indexOf('{', declarationStart);
  if (objectStart === -1) {
    throw new Error(`Cannot find object literal for ${declarationName}`);
  }

  const objectLiteral = sliceBalancedObject(source, objectStart);
  const value = vm.runInNewContext(`(${objectLiteral})`, {}, { timeout: 1000 }) as unknown;

  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${declarationName} did not evaluate to an object`);
  }

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
      .map(([name, url]) => [normalizeInlineText(name), url.trim()]),
  );
}

function sliceBalancedObject(source: string, objectStart: number): string {
  let depth = 0;
  let quote: '"' | "'" | '`' | '' = '';
  let escaped = false;

  for (let index = objectStart; index < source.length; index += 1) {
    const char = source[index];

    if (quote) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === quote) {
        quote = '';
      }
      continue;
    }

    if (char === '"' || char === "'" || char === '`') {
      quote = char;
      continue;
    }

    if (char === '{') depth += 1;
    if (char === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(objectStart, index + 1);
    }
  }

  throw new Error('Unterminated object literal');
}

export function isCharacterEntry(entry: Pick<RawEntry, 'comment'>): boolean {
  const comment = entry.comment ?? '';
  return includeCommentPattern.test(comment) && !excludeCommentPattern.test(comment);
}

export function buildCharacterData(
  source: unknown,
  images49: ImageMap,
  images50: ImageMap,
  now = new Date(),
): CharacterData {
  const entries = ((source as RawSource).data?.character_book?.entries ?? []) as RawEntry[];
  const characterEntries = entries.filter(isCharacterEntry);
  const characters = characterEntries
    .map((entry) => parseCharacterEntry(entry, images49, images50))
    .filter((character) => character.name)
    .sort((a, b) => a.id - b.id);

  return {
    schemaVersion: 1,
    sourceVersion: '5.0',
    generatedAt: now.toISOString(),
    stats: {
      sourceEntries: entries.length,
      characterCount: characters.length,
      imageCount49: Object.keys(images49).length,
      imageCount50: Object.keys(images50).length,
      excludedEntries: entries.length - characters.length,
      namelessCount: characterEntries.length - characters.length,
      missingRealmCount: characters.filter((character) => character.realmTier === '未知').length,
      missingImageCount: characters.filter((character) => !character.images.v49 && !character.images.v50).length,
    },
    characters,
  };
}

export function parseCharacterEntry(entry: RawEntry, images49: ImageMap, images50: ImageMap): CharacterRecord {
  const content = normalizeText(entry.content ?? '');
  const fields = extractFields(content);
  const comment = normalizeInlineText(entry.comment ?? '');
  const keys = (entry.keys ?? []).map(normalizeInlineText).filter(Boolean);
  const name = pickName(fields, comment, keys, content);
  const aliases = keys.filter((key) => key !== name);
  const realm = firstNonEmpty(fields['境界']);

  return {
    id: entry.id ?? -1,
    name,
    aliases,
    enabled: entry.enabled !== false,
    sourceComment: comment,
    identity: firstNonEmpty(fields['身份'], fields['地位']),
    position: firstNonEmpty(fields['职位']),
    gender: normalizeGender(firstNonEmpty(fields['性别'])),
    world: normalizeWorld(comment, realm, content),
    realm,
    realmTier: normalizeRealmTier(realm),
    race: firstNonEmpty(fields['种族']),
    appearance: firstNonEmpty(fields['外貌'], fields['角色外观']),
    personality: firstNonEmpty(fields['性格']),
    ability: firstNonEmpty(fields['能力'], fields['功法'], fields['神通']),
    deeds: firstNonEmpty(fields['事迹']),
    rawText: content,
    images: {
      v49: images49[name] ?? '',
      v50: images50[name] ?? '',
    },
  };
}

function extractFields(content: string): Record<string, string[]> {
  const fields: Record<string, string[]> = {};
  const labelPattern = new RegExp(
    `(?:^|\\n|\\s{2,}|[-·*#]\\s*)(?:[-·*#\\s]*)(?:\\*\\*)?(${labelNames.join('|')})(?:\\*\\*)?\\s*[:：]\\s*`,
    'g',
  );
  const matches = [...content.matchAll(labelPattern)];

  for (let index = 0; index < matches.length; index += 1) {
    const match = matches[index];
    const label = match?.[1];
    if (!label) continue;

    const start = (match.index ?? 0) + match[0].length;
    const end = matches[index + 1]?.index ?? content.length;
    const value = normalizeFieldValue(content.slice(start, end));
    if (!value) continue;
    fields[label] = [...(fields[label] ?? []), value];
  }

  return fields;
}

function pickName(fields: Record<string, string[]>, comment: string, keys: string[], content: string): string {
  const fieldName = firstNonEmpty(fields['姓名'], fields['名称']);
  if (fieldName) return cleanupName(fieldName);

  const commentName = comment.match(/[：:](.+)$/)?.[1];
  if (commentName) return cleanupName(commentName);

  const titleName = content.match(/人物设定\s*·\s*([^\n\r]+)/)?.[1];
  if (titleName) return cleanupName(titleName);

  return cleanupName(keys.find((key) => isLikelyName(key)) ?? keys[keys.length - 1] ?? '');
}

function isLikelyName(value: string): boolean {
  return value.length >= 2 && value.length <= 5 && !nonNameWords.test(value);
}

function cleanupName(value: string): string {
  return normalizeInlineText(value)
    .replace(/\(.+\)$/, '')
    .replace(/（.+）$/, '')
    .replace(/^(血神·)/, '')
    .replace(/(宫主|掌教|长老)$/, '')
    .trim();
}

function normalizeGender(value: string): Gender {
  if (/男/.test(value)) return '男';
  if (/女/.test(value)) return '女';
  return '未知';
}

function normalizeWorld(comment: string, realm: string, content: string): World {
  if (/仙界/.test(comment) || /真仙|金仙|玄仙|仙帝|超脱/.test(realm)) return '仙界';
  if (/玄天界/.test(comment) || /炼气|筑基|金丹|元婴|化神|炼虚|合体|大乘|渡劫|凡人/.test(realm)) return '玄天界';
  if (/仙界/.test(content)) return '仙界';
  if (/玄天界/.test(content)) return '玄天界';
  return '未知';
}

function firstNonEmpty(...values: Array<string[] | string | undefined>): string {
  for (const value of values) {
    if (Array.isArray(value)) {
      const found = value.find(Boolean);
      if (found) return found;
      continue;
    }
    if (value) return value;
  }
  return '';
}

function normalizeText(value: string): string {
  return value.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
}

function normalizeInlineText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function normalizeFieldValue(value: string): string {
  return normalizeText(value)
    .replace(/^\s*[-·]\s*/gm, '')
    .replace(/\*\*/g, '')
    .trim();
}
