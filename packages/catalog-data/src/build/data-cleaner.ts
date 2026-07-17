import vm from 'node:vm';
import { z } from 'zod';
import {
  GENDERS,
  REALM_TIERS,
  WORLDS,
  AFFILIATIONS,
  normalizeRealmTier,
  type CharacterData,
  type CharacterPortraitVariants,
  type CharacterRecord,
  type Gender,
  type RealmTier,
  type World,
} from '@daoyuan/catalog/character/domain';
import {
  REGISTERED_VERSION_KEYS,
  getCatalogVersionCapabilities,
  resolveConcreteVersionKey,
  type ConcreteVersionKey,
} from '@daoyuan/catalog/versioning';
import {
  type LoreCategory,
  type LoreData,
  type LoreRecord,
} from '@daoyuan/catalog/lore/domain';
import {
  classifyEntry,
  deriveLoreTitleFromConfig,
  loreCategoryFromBucket,
  type CompiledExtractionConfig,
} from './extraction-config';
import { decodeSourceBookEntries, type SourceBookEntry } from '../source/source-json';

type CharacterImages = Record<ConcreteVersionKey, string>;
type RawEntry = SourceBookEntry;

const imageMapDeclarationSchema = z.record(z.string(), z.string());

export type ImageMap = Record<string, string>;
export type ImageMapsByVersion = Record<ConcreteVersionKey, ImageMap>;
export type PortraitVariantImageMapsByVersion = Partial<Record<'female', ImageMapsByVersion>>;
export type SourceImageOverrideMap = Record<string, string | null>;
export type SourceImageOverrideMapsByVersion = Record<ConcreteVersionKey, SourceImageOverrideMap>;
type AffiliationMap = Record<string, string[]>;
type GenderMap = Record<string, Gender>;
export type TextReplacementMap = Record<string, string>;

export interface SourceImageOverrides {
  images: Partial<SourceImageOverrideMapsByVersion>;
  portraitVariants: Partial<Record<'female', Partial<SourceImageOverrideMapsByVersion>>>;
}

export interface VersionedCharacterOverlayMap {
  all: CharacterOverlayMap;
  versions: Partial<Record<ConcreteVersionKey, CharacterOverlayMap>>;
  sourceImages: SourceImageOverrides;
  textReplacements: TextReplacementMap;
}

const KNOWN_FACTIONS_STATIC = AFFILIATIONS;
export interface CharacterOverlay {
  name?: string;
  aliases?: string[];
  description?: string;
  affiliation?: string;
  affiliations?: string[];
  gender?: Gender;
  world?: World;
  realm?: string;
  realmTier?: RealmTier;
  images?: Partial<CharacterImages>;
  portraitVariants?: {
    female?: Partial<CharacterImages>;
  };
}

export type CharacterOverlayMap = Record<string, CharacterOverlay>;

type ParsedFieldName =
  | '姓名'
  | '名称'
  | '别名'
  | '宗门/势力'
  | '性别'
  | '世界'
  | '境界';

const nonNameWords = /(身法|步|体|诀|经|法|剑|手镯|护身|钓竿|大帝|宗主|圣女|长老|掌教|阁主|夫人|大兄|少主|公主|王|帝)$/;
const fieldAliases = new Map<string, ParsedFieldName | undefined>([
  ['姓名', '姓名'],
  ['名称', '名称'],
  ['名字', '名称'],
  ['道号', '名称'],
  ['别名', '别名'],
  ['别称', '别名'],
  ['绰号', '别名'],
  ['宗门/势力', '宗门/势力'],
  ['宗门势力', '宗门/势力'],
  ['宗门', '宗门/势力'],
  ['势力', '宗门/势力'],
  ['所属宗门', '宗门/势力'],
  ['所属势力', '宗门/势力'],
  ['所属', '宗门/势力'],
  ['阵营', '宗门/势力'],
  ['身份', '宗门/势力'],
  ['身份/称号', '宗门/势力'],
  ['身份称号', '宗门/势力'],
  ['称号', '宗门/势力'],
  ['职位', '宗门/势力'],
  ['职业', '宗门/势力'],
  ['地位', '宗门/势力'],
  ['宗门地位', '宗门/势力'],
  ['性别', '性别'],
  ['世界', '世界'],
  ['所在世界', '世界'],
  ['境界', '境界'],
  ['修为', '境界'],
  ['实力等级', '境界'],
  ['等级', '境界'],
  ['种族', undefined],
  ['年龄', undefined],
  ['灵根', undefined],
  ['体质', undefined],
  ['特殊体质', undefined],
  ['外貌', undefined],
  ['容貌', undefined],
  ['外貌描述', undefined],
  ['外貌特征', undefined],
  ['角色外观', undefined],
  ['形体', undefined],
  ['面容', undefined],
  ['衣着习惯', undefined],
  ['足部', undefined],
  ['性格', undefined],
  ['角色性格', undefined],
  ['核心性格', undefined],
  ['性格与行为', undefined],
  ['行事作风', undefined],
  ['行为习惯', undefined],
  ['能力', undefined],
  ['核心能力', undefined],
  ['特殊手段', undefined],
  ['底牌', undefined],
  ['功法', undefined],
  ['功法能力', undefined],
  ['功法/能力', undefined],
  ['主修功法', undefined],
  ['主修', undefined],
  ['核心', undefined],
  ['神通', undefined],
  ['本命法器', undefined],
  ['法宝', undefined],
  ['护身法宝', undefined],
  ['拥有武器', undefined],
  ['特殊技能与道具', undefined],
  ['特性', undefined],
  ['事迹', undefined],
  ['地位事迹', undefined],
  ['宗门地位/事迹', undefined],
  ['行为记录', undefined],
  ['特殊经历', undefined],
  ['人生理念', undefined],
  ['行动准则', undefined],
  ['禁忌/厌恶', undefined],
  ['兴趣爱好', undefined],
  ['典型行为模式', undefined],
  ['优点', undefined],
  ['缺点', undefined],
  ['口头禅/常用语', undefined],
  ['内在表现', undefined],
  ['基础', undefined],
  ['基础信息', undefined],
  ['基本信息', undefined],
  ['角色信息', undefined],
  ['其他', undefined],
  ['出身', undefined],
]);
const sectionHeadingNames = [
  '基础',
  '基础信息',
  '基本信息',
  '角色信息',
  '外貌',
  '外貌特征',
  '角色外观',
  '角色性格',
  '性格与行为',
  '能力',
  '核心能力',
  '功法能力',
  '功法/能力',
  '特殊技能与道具',
  '地位事迹',
  '宗门地位/事迹',
  '行为记录',
  '其他',
];
const labelPatternSource = [...fieldAliases.keys()]
  .sort((a, b) => b.length - a.length)
  .map(escapeRegExp)
  .join('|');
const sectionHeadingPatternSource = sectionHeadingNames
  .sort((a, b) => b.length - a.length)
  .map(escapeRegExp)
  .join('|');
const genericBoundaryLabelPatternSource = '[\\u3400-\\u9fff\\w/()（）-]{2,32}';
const inlineBoundaryPattern = new RegExp(
  `[ \\t]+(?:${labelPatternSource}|${genericBoundaryLabelPatternSource})\\s*[:：].*$`,
);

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

  const parsed = imageMapDeclarationSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error(`${declarationName} did not evaluate to an object`);
  }

  return Object.fromEntries(
    Object.entries(parsed.data)
      .map(([name, url]) => normalizeImageMapEntry(name, url)),
  );
}

export function extractOptionalImageMapFromDeclaration(source: string, declarationName: string): ImageMap {
  try {
    return extractImageMapFromDeclaration(source, declarationName);
  } catch (error) {
    if (error instanceof Error && error.message === `Cannot find const ${declarationName}`) {
      return {};
    }
    throw error;
  }
}

function normalizeImageMapEntry(name: string, url: string): [string, string] {
  let normalizedName = normalizeInlineText(name);
  let normalizedUrl = url.trim();
  const protocolSuffix = normalizedName.match(/:(https?)$/i);

  if (protocolSuffix && normalizedUrl.startsWith('//')) {
    normalizedName = normalizedName.slice(0, -protocolSuffix[0].length);
    normalizedUrl = `${protocolSuffix[1].toLowerCase()}:${normalizedUrl}`;
  } else if (normalizedUrl.startsWith('//')) {
    normalizedUrl = `https:${normalizedUrl}`;
  }

  return [normalizedName, normalizedUrl];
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

export function isCharacterEntry(entry: Pick<RawEntry, 'comment'>, config: CompiledExtractionConfig): boolean {
  return classifyEntry(entry.comment ?? '', config) === 'character';
}

export function buildCharacterData(
  source: unknown,
  imagesByVersion: ImageMapsByVersion,
  now = new Date(),
  overlays: CharacterOverlayMap = {},
  sourceVersion: ConcreteVersionKey = 'v50',
  textReplacements: TextReplacementMap = {},
  config: CompiledExtractionConfig,
  portraitVariantImagesByVersion: PortraitVariantImageMapsByVersion = {},
): CharacterData {
  const entries = decodeSourceBookEntries(source).map((entry) =>
    applyEntryTextReplacements(entry, textReplacements),
  );
  const concreteVersion = resolveConcreteVersionKey(sourceVersion);
  const affiliationMap = extractAffiliationMap(entries);
  const genderMap = extractGenderMap(entries);
  const knownFactions = extractKnownFactions(entries);
  const characterEntries = entries.filter((entry) => isCharacterEntry(entry, config));
  const characters = characterEntries
    .map((entry) => parseCharacterEntry(entry, imagesByVersion, affiliationMap, knownFactions, genderMap, concreteVersion))
    .map((character) => applyCharacterOverlay(character, overlays, concreteVersion))
    .map((character) => applyPortraitVariantImages(character, portraitVariantImagesByVersion, concreteVersion))
    .map((character) => applyCharacterTextReplacements(character, textReplacements))
    .filter((character) => character.name)
    .sort((a, b) => a.id - b.id);

  return {
    schemaVersion: 2,
    sourceVersion,
    generatedAt: now.toISOString(),
    stats: {
      sourceEntries: entries.length,
      characterCount: characters.length,
      imageCount: Object.keys(imagesByVersion[concreteVersion]).length,
      femalePortraitVariantCount: characters.filter((character) => character.portraitVariants?.female?.image).length,
      excludedEntries: entries.length - characters.length,
      namelessCount: characterEntries.length - characters.length,
      missingGenderCount: characters.filter((character) => character.gender === '未知').length,
      missingRealmCount: characters.filter((character) => character.realmTier === '未知').length,
      missingImageCount: characters.filter((character) => !character.image).length,
    },
    characters,
  };
}

// ---------------------------------------------------------------------------
// Lore / mechanics extraction from world-book entries
//
// Lore entries have no field grammar like characters, so they are classified by
// comment via a positive allowlist (first match wins) and kept as raw markdown.
// Any entry not matched by a rule below stays excluded (safe failure mode):
// engine / gameplay directives (状态栏, 变量, 生成规则, 判定, 审查, …) are never
// emitted. Character entries are short-circuited before classification.
// ---------------------------------------------------------------------------

export function classifyLoreEntry(entry: Pick<RawEntry, 'comment'>, config: CompiledExtractionConfig): LoreCategory | null {
  const bucket = classifyEntry(entry.comment ?? '', config);
  return loreCategoryFromBucket(bucket);
}

export function deriveLoreTitle(comment: string, config: CompiledExtractionConfig): string {
  return deriveLoreTitleFromConfig(comment, config);
}

export function buildLoreData(
  source: unknown,
  now = new Date(),
  sourceVersion: ConcreteVersionKey = 'v50',
  config: CompiledExtractionConfig,
): LoreData {
  const entries = decodeSourceBookEntries(source);

  const loreEntries = entries
    .map((entry) => {
      const category = classifyLoreEntry(entry, config);
      if (!category) return null;

      const record: LoreRecord = {
        id: entry.id ?? -1,
        category,
        title: deriveLoreTitle(entry.comment ?? '', config),
        keys: (entry.keys ?? []).map(normalizeInlineText).filter(Boolean),
        enabled: entry.enabled !== false,
        sourceComment: normalizeInlineText(entry.comment ?? ''),
        rawText: normalizeText(entry.content ?? ''),
      };
      return record;
    })
    .filter((record): record is LoreRecord => record !== null)
    .sort((a, b) => a.id - b.id);

  const byCategory = Object.fromEntries(
    config.categories.lore.map((category) => [category, 0]),
  ) as Record<LoreCategory, number>;
  for (const entry of loreEntries) {
    byCategory[entry.category] += 1;
  }

  return {
    schemaVersion: 1,
    sourceVersion,
    generatedAt: now.toISOString(),
    stats: {
      sourceEntries: entries.length,
      loreCount: loreEntries.length,
      byCategory,
    },
    entries: loreEntries,
  };
}

function applyEntryTextReplacements(entry: RawEntry, replacements: TextReplacementMap): RawEntry {
  if (Object.keys(replacements).length === 0) return entry;

  return {
    ...entry,
    comment: replaceOptionalText(entry.comment, replacements),
    keys: entry.keys?.map((key) => replaceText(key, replacements)),
    content: replaceOptionalText(entry.content, replacements),
  };
}

export function parseCharacterOverlayMap(value: unknown, label = 'character overlay'): CharacterOverlayMap {
  if (!isPlainObject(value)) {
    throw new Error(`${label} must be an object keyed by character name`);
  }

  const overlays: CharacterOverlayMap = {};
  for (const [rawName, rawOverlay] of Object.entries(value)) {
    const name = normalizeInlineText(rawName);
    if (!name) {
      throw new Error(`${label} contains an empty character name`);
    }
    if (!isPlainObject(rawOverlay)) {
      throw new Error(`${label}.${name} must be an object`);
    }

    overlays[name] = parseCharacterOverlay(rawOverlay, `${label}.${name}`);
  }

  return overlays;
}

const TEXT_REPLACEMENTS_BUCKET = '$textReplacements';
const SOURCE_IMAGES_BUCKET = '$sourceImages';
const overlayBucketKeys = new Set(['$all', TEXT_REPLACEMENTS_BUCKET, SOURCE_IMAGES_BUCKET, ...REGISTERED_VERSION_KEYS]);

export function emptySourceImageOverrides(): SourceImageOverrides {
  return {
    images: {},
    portraitVariants: {},
  };
}

function parseVersionedCharacterOverlayMapUnchecked(value: unknown, label: string): VersionedCharacterOverlayMap {
  if (!isPlainObject(value)) {
    throw new Error(`${label} must be an object keyed by character name or version bucket`);
  }

  if ('latest' in value) {
    throw new Error(`${label}.latest is not supported; use ${REGISTERED_VERSION_KEYS.join(', ')} or $all`);
  }

  const entries = Object.entries(value);
  const hasBucket = entries.some(([key]) => overlayBucketKeys.has(key));
  if (!hasBucket) {
    return {
      all: parseCharacterOverlayMap(value, label),
      versions: {},
      sourceImages: emptySourceImageOverrides(),
      textReplacements: {},
    };
  }

  const looseAll: Record<string, unknown> = {};
  const versions: Partial<Record<ConcreteVersionKey, CharacterOverlayMap>> = {};
  let all: CharacterOverlayMap = {};
  let sourceImages = emptySourceImageOverrides();
  let textReplacements: TextReplacementMap = {};

  for (const [key, bucket] of entries) {
    if (key === '$all') {
      all = mergeCharacterOverlayMaps(all, parseCharacterOverlayMap(bucket, `${label}.$all`));
      continue;
    }

    if (key === TEXT_REPLACEMENTS_BUCKET) {
      textReplacements = parseTextReplacementMap(bucket, `${label}.${TEXT_REPLACEMENTS_BUCKET}`);
      continue;
    }

    if (key === SOURCE_IMAGES_BUCKET) {
      sourceImages = mergeSourceImageOverrides(
        sourceImages,
        parseSourceImageOverrides(bucket, `${label}.${SOURCE_IMAGES_BUCKET}`),
      );
      continue;
    }

    if (REGISTERED_VERSION_KEYS.includes(key as ConcreteVersionKey)) {
      const version = key as ConcreteVersionKey;
      versions[version] = parseCharacterOverlayMap(bucket, `${label}.${version}`);
      continue;
    }

    looseAll[key] = bucket;
  }

  return {
    all: mergeCharacterOverlayMaps(all, parseCharacterOverlayMap(looseAll, `${label}.$all`)),
    versions,
    sourceImages,
    textReplacements,
  };
}

export function parseVersionedCharacterOverlayMap(
  value: unknown,
  label = 'character overlay',
): VersionedCharacterOverlayMap {
  let parseError: unknown;
  const parsed = z.unknown().transform((source, context) => {
    try {
      return parseVersionedCharacterOverlayMapUnchecked(source, label);
    } catch (error) {
      parseError = error;
      context.addIssue({
        code: 'custom',
        message: error instanceof Error ? error.message : `${label} is invalid`,
      });
      return z.NEVER;
    }
  }).safeParse(value);
  if (parsed.success) return parsed.data;
  if (parseError instanceof Error) throw parseError;
  throw parsed.error;
}

function parseSourceImageOverrides(value: unknown, label: string): SourceImageOverrides {
  if (!isPlainObject(value)) {
    throw new Error(`${label} must be an object keyed by version`);
  }

  if ('latest' in value) {
    throw new Error(`${label}.latest is not supported; use ${REGISTERED_VERSION_KEYS.join(', ')} or $all`);
  }

  const sourceImages = emptySourceImageOverrides();

  for (const [key, bucket] of Object.entries(value)) {
    if (!REGISTERED_VERSION_KEYS.includes(key as ConcreteVersionKey)) {
      throw new Error(`${label}.${key} must be one of: ${REGISTERED_VERSION_KEYS.join(', ')}`);
    }
    const version = key as ConcreteVersionKey;
    const parsed = parseSourceImageOverrideBucket(bucket, `${label}.${version}`);
    if (parsed.images) {
      sourceImages.images[version] = mergeSourceImageMaps(sourceImages.images[version], parsed.images);
    }
    const female = parsed.portraitVariants?.female;
    if (female) {
      sourceImages.portraitVariants.female = {
        ...sourceImages.portraitVariants.female,
        [version]: mergeSourceImageMaps(sourceImages.portraitVariants.female?.[version], female),
      };
    }
  }

  return sourceImages;
}

interface SourceImageOverrideBucket {
  images?: SourceImageOverrideMap;
  portraitVariants?: {
    female?: SourceImageOverrideMap;
  };
}

function parseSourceImageOverrideBucket(
  value: unknown,
  label: string,
): SourceImageOverrideBucket {
  if (!isPlainObject(value)) {
    throw new Error(`${label} must be an object`);
  }

  const sourceImages: SourceImageOverrideBucket = {
    portraitVariants: {},
  };
  if ('images' in value) {
    sourceImages.images = parseSourceImageMap(value.images, `${label}.images`);
  }
  if ('portraitVariants' in value) {
    sourceImages.portraitVariants = parseSourcePortraitVariantImages(value.portraitVariants, `${label}.portraitVariants`);
  }
  return sourceImages;
}

function parseSourcePortraitVariantImages(value: unknown, label: string): SourceImageOverrideBucket['portraitVariants'] {
  if (!isPlainObject(value)) {
    throw new Error(`${label} must be an object`);
  }

  const portraitVariants: SourceImageOverrideBucket['portraitVariants'] = {};
  if ('female' in value) {
    portraitVariants.female = parseSourceImageMap(value.female, `${label}.female`);
  }
  return portraitVariants;
}

function parseSourceImageMap(value: unknown, label: string): SourceImageOverrideMap {
  if (!isPlainObject(value)) {
    throw new Error(`${label} must be an object keyed by character name`);
  }

  const images: SourceImageOverrideMap = {};
  for (const [rawName, rawImage] of Object.entries(value)) {
    const name = normalizeInlineText(rawName);
    if (!name) {
      throw new Error(`${label} contains an empty character name`);
    }
    images[name] = rawImage === null ? null : readOverlayString(rawImage, `${label}.${name}`);
  }
  return images;
}

function mergeSourceImageMaps(
  left: SourceImageOverrideMap | undefined,
  right: SourceImageOverrideMap,
): SourceImageOverrideMap {
  return {
    ...(left ?? {}),
    ...right,
  };
}

function mergeSourceImageOverrides(left: SourceImageOverrides, right: SourceImageOverrides): SourceImageOverrides {
  const images: Partial<SourceImageOverrideMapsByVersion> = { ...left.images };
  const female: Partial<SourceImageOverrideMapsByVersion> = { ...(left.portraitVariants.female ?? {}) };

  for (const version of REGISTERED_VERSION_KEYS) {
    if (right.images[version]) {
      images[version] = mergeSourceImageMaps(images[version], right.images[version]);
    }
    const rightFemale = right.portraitVariants.female?.[version];
    if (rightFemale) {
      female[version] = mergeSourceImageMaps(female[version], rightFemale);
    }
  }

  return {
    images,
    portraitVariants: {
      ...(Object.keys(female).length > 0 ? { female } : {}),
    },
  };
}

function parseTextReplacementMap(value: unknown, label: string): TextReplacementMap {
  if (!isPlainObject(value)) {
    throw new Error(`${label} must be an object keyed by source text`);
  }

  const replacements: TextReplacementMap = {};
  for (const [sourceText, replacementText] of Object.entries(value)) {
    const source = normalizeInlineText(sourceText);
    if (!source) {
      throw new Error(`${label} contains an empty source text`);
    }
    replacements[source] = readOverlayString(replacementText, `${label}.${source}`);
  }

  return replacements;
}

export function resolveCharacterOverlaysForVersion(
  referenceOverlays: CharacterOverlayMap,
  manualOverlays: VersionedCharacterOverlayMap,
  version: ConcreteVersionKey,
): CharacterOverlayMap {
  return mergeCharacterOverlayMaps(
    referenceOverlays,
    manualOverlays.all,
    manualOverlays.versions[version] ?? {},
  );
}

function emptyImageMapsByVersion(): ImageMapsByVersion {
  return Object.fromEntries(REGISTERED_VERSION_KEYS.map((version) => [version, {}])) as ImageMapsByVersion;
}

export function applySourceImageOverrides(
  imagesByVersion: ImageMapsByVersion,
  overridesByVersion: Partial<SourceImageOverrideMapsByVersion> = {},
): ImageMapsByVersion {
  const next = emptyImageMapsByVersion();
  for (const version of REGISTERED_VERSION_KEYS) {
    next[version] = applySourceImageMapOverrides(imagesByVersion[version], overridesByVersion[version]);
  }
  return next;
}

export function applySourceImageMapOverrides(
  imageMap: ImageMap,
  overrides: SourceImageOverrideMap | undefined = {},
): ImageMap {
  const next = { ...imageMap };
  for (const [name, sourceUrl] of Object.entries(overrides)) {
    if (sourceUrl === null) {
      delete next[name];
    } else {
      next[name] = sourceUrl;
    }
  }
  return next;
}

export function applyPortraitVariantSourceImageOverrides(
  imagesByVariant: PortraitVariantImageMapsByVersion,
  sourceImageOverrides: SourceImageOverrides,
): PortraitVariantImageMapsByVersion {
  return {
    ...imagesByVariant,
    ...(imagesByVariant.female || sourceImageOverrides.portraitVariants.female
      ? {
          female: applySourceImageOverrides(
            imagesByVariant.female ?? emptyImageMapsByVersion(),
            sourceImageOverrides.portraitVariants.female,
          ),
        }
      : {}),
  };
}

export function mergeCharacterOverlayMaps(...maps: CharacterOverlayMap[]): CharacterOverlayMap {
  const merged: CharacterOverlayMap = {};

  for (const map of maps) {
    for (const [rawName, overlay] of Object.entries(map)) {
      const name = normalizeInlineText(rawName);
      if (!name) continue;
      merged[name] = mergeCharacterOverlay(merged[name], overlay);
    }
  }

  return merged;
}

export function applyCharacterOverlay(
  character: CharacterRecord,
  overlays: CharacterOverlayMap,
  selectedVersion: ConcreteVersionKey = 'v50',
): CharacterRecord {
  const overlay = overlays[character.name];
  if (!overlay) return character;

  const realm = overlay.realm ?? character.realm;
  const realmTier = overlay.realmTier ?? (overlay.realm === undefined ? character.realmTier : normalizeRealmTier(realm));
  const overlayAffiliations = overlay.affiliations ?? (overlay.affiliation === undefined ? undefined : splitAffiliationList(overlay.affiliation));
  const affiliations = overlayAffiliations ?? character.affiliations ?? splitAffiliationList(character.affiliation);
  const affiliation = overlay.affiliation ?? (overlayAffiliations ? formatAffiliations(affiliations) : character.affiliation);
  const overlayFemaleImage = overlay.portraitVariants?.female && selectedVersion in overlay.portraitVariants.female
    ? (overlay.portraitVariants.female[selectedVersion] ?? '')
    : undefined;
  const portraitVariants = overlayFemaleImage === undefined
    ? character.portraitVariants
    : mergeFemalePortraitVariant(character.portraitVariants, overlayFemaleImage);

  return {
    ...character,
    name: overlay.name ?? character.name,
    aliases: overlay.aliases ?? character.aliases,
    description: overlay.description ?? character.description,
    affiliation,
    affiliations,
    gender: overlay.gender ?? character.gender,
    world: overlay.world ?? character.world,
    realm,
    realmTier,
    image: overlay.images && selectedVersion in overlay.images ? (overlay.images[selectedVersion] ?? '') : character.image,
    ...(portraitVariants ? { portraitVariants } : {}),
  };
}

function applyPortraitVariantImages(
  character: CharacterRecord,
  imagesByVariant: PortraitVariantImageMapsByVersion,
  selectedVersion: ConcreteVersionKey,
): CharacterRecord {
  if (!supportsPortraitVariantsForVersion(selectedVersion) || character.gender !== '男') return character;
  const femaleImage = imagesByVariant.female?.[selectedVersion]?.[character.name]?.trim();
  if (!femaleImage) return character;
  return {
    ...character,
    portraitVariants: mergeFemalePortraitVariant(character.portraitVariants, femaleImage),
  };
}

function mergeFemalePortraitVariant(
  current: CharacterPortraitVariants | undefined,
  image: string,
): CharacterPortraitVariants | undefined {
  if (!image) {
    return undefined;
  }
  return {
    ...current,
    female: {
      ...current?.female,
      image,
    },
  };
}

function supportsPortraitVariantsForVersion(version: ConcreteVersionKey): boolean {
  return getCatalogVersionCapabilities(version).portraitVariants;
}

export function applyCharacterTextReplacements(
  character: CharacterRecord,
  replacements: TextReplacementMap,
): CharacterRecord {
  if (Object.keys(replacements).length === 0) return character;

  return {
    ...character,
    name: replaceText(character.name, replacements),
    aliases: character.aliases.map((alias) => replaceText(alias, replacements)),
    sourceComment: replaceText(character.sourceComment, replacements),
    description: replaceOptionalText(character.description, replacements),
    identity: replaceOptionalText(character.identity, replacements),
    position: replaceOptionalText(character.position, replacements),
    appearance: replaceOptionalText(character.appearance, replacements),
    personality: replaceOptionalText(character.personality, replacements),
    ability: replaceOptionalText(character.ability, replacements),
    deeds: replaceOptionalText(character.deeds, replacements),
    affiliation: replaceText(character.affiliation, replacements),
    affiliations: character.affiliations?.map((affiliation) => replaceText(affiliation, replacements)),
    realm: replaceText(character.realm, replacements),
    rawText: replaceText(character.rawText, replacements),
  };
}

function replaceOptionalText(value: string | undefined, replacements: TextReplacementMap): string | undefined {
  return value === undefined ? undefined : replaceText(value, replacements);
}

function replaceText(value: string, replacements: TextReplacementMap): string {
  let next = value;
  for (const [source, replacement] of Object.entries(replacements)) {
    next = next.replaceAll(source, replacement);
  }
  return next;
}

export function parseCharacterEntry(
  entry: RawEntry,
  imagesByVersion: ImageMapsByVersion,
  affiliationMap: AffiliationMap = {},
  knownFactions: string[] = [],
  genderMapOrSelectedVersion: GenderMap | ConcreteVersionKey = {},
  selectedVersion: ConcreteVersionKey = 'v50',
): CharacterRecord {
  const content = normalizeText(entry.content ?? '');
  const fields = extractFields(content);
  const comment = normalizeInlineText(entry.comment ?? '');
  const keys = (entry.keys ?? []).map(normalizeInlineText).filter(Boolean);
  const genderMap = typeof genderMapOrSelectedVersion === 'string' ? {} : genderMapOrSelectedVersion;
  const version = typeof genderMapOrSelectedVersion === 'string' ? genderMapOrSelectedVersion : selectedVersion;
  const name = pickName(fields, comment, keys, content);
  const aliases = uniqueStrings([
    ...keys.filter((key) => key !== name),
    ...((fields['别名'] ?? []).flatMap(splitAliases).filter((alias) => alias !== name)),
  ]);
  const realm = normalizeRealmValue(firstNonEmpty(fields['境界']));
  const rawAffiliation = firstNonEmpty(fields['宗门/势力']);
  const explicitGender = normalizeGender(firstNonEmpty(fields['性别']));
  const mappedAffiliations = affiliationMap[name] ?? [];
  const rawAffiliations = cleanupAffiliations(rawAffiliation, knownFactions);
  const affiliations = uniqueStrings([
    ...(mappedAffiliations.length > 0 ? rawAffiliations.filter((affiliation) => isKnownAffiliation(affiliation, knownFactions)) : rawAffiliations),
    ...mappedAffiliations,
  ]);
  const affiliation = formatAffiliations(affiliations);
  const image = imagesByVersion[version][name] ?? '';

  return {
    id: entry.id ?? -1,
    name,
    aliases,
    enabled: entry.enabled !== false,
    sourceComment: comment,
    affiliation,
    affiliations,
    gender: explicitGender === '未知' ? (genderMap[name] ?? explicitGender) : explicitGender,
    world: normalizeWorld(firstNonEmpty(fields['世界']), comment, realm, content),
    realm,
    realmTier: normalizeRealmTier(realm),
    rawText: content,
    image,
  };
}

function parseCharacterOverlay(value: Record<string, unknown>, label: string): CharacterOverlay {
  const overlay: CharacterOverlay = {};

  if ('aliases' in value) {
    if (!Array.isArray(value.aliases) || !value.aliases.every((item) => typeof item === 'string')) {
      throw new Error(`${label}.aliases must be an array of strings`);
    }
    overlay.aliases = value.aliases.map(normalizeInlineText).filter(Boolean);
  }

  if ('affiliations' in value) {
    if (!Array.isArray(value.affiliations) || !value.affiliations.every((item) => typeof item === 'string')) {
      throw new Error(`${label}.affiliations must be an array of strings`);
    }
    overlay.affiliations = uniqueStrings(value.affiliations.map(normalizeInlineText).filter(Boolean));
  }

  for (const field of ['name', 'description', 'affiliation', 'realm'] as const) {
    if (field in value) {
      const text = readOverlayString(value[field], `${label}.${field}`);
      overlay[field] = field === 'realm' ? normalizeRealmValue(text) : text;
    }
  }

  if ('gender' in value) {
    overlay.gender = normalizeOverlayGender(readOverlayString(value.gender, `${label}.gender`), `${label}.gender`);
  }

  if ('world' in value) {
    overlay.world = normalizeOverlayWorld(readOverlayString(value.world, `${label}.world`), `${label}.world`);
  }

  if ('realmTier' in value) {
    overlay.realmTier = normalizeOverlayRealmTier(readOverlayString(value.realmTier, `${label}.realmTier`), `${label}.realmTier`);
  }

  if ('images' in value) {
    overlay.images = parseOverlayImages(value.images, `${label}.images`);
  }

  if ('portraitVariants' in value) {
    overlay.portraitVariants = parseOverlayPortraitVariants(value.portraitVariants, `${label}.portraitVariants`);
  }

  return overlay;
}

function parseOverlayImages(value: unknown, label: string): Partial<CharacterImages> {
  if (!isPlainObject(value)) {
    throw new Error(`${label} must be an object`);
  }

  const images: Partial<CharacterImages> = {};
  for (const version of REGISTERED_VERSION_KEYS) {
    if (version in value) {
      images[version] = readOverlayString(value[version], `${label}.${version}`);
    }
  }
  return images;
}

function parseOverlayPortraitVariants(value: unknown, label: string): CharacterOverlay['portraitVariants'] {
  if (!isPlainObject(value)) {
    throw new Error(`${label} must be an object`);
  }

  const portraitVariants: CharacterOverlay['portraitVariants'] = {};
  if ('female' in value) {
    portraitVariants.female = parseOverlayImages(value.female, `${label}.female`);
  }
  return portraitVariants;
}

function mergeCharacterOverlay(base: CharacterOverlay | undefined, overlay: CharacterOverlay): CharacterOverlay {
  if (!base) return overlay;

  return {
    ...base,
    ...overlay,
    aliases: overlay.aliases ?? base.aliases,
    images: overlay.images ? { ...base.images, ...overlay.images } : base.images,
    portraitVariants: overlay.portraitVariants
      ? {
          ...base.portraitVariants,
          ...overlay.portraitVariants,
          female: overlay.portraitVariants.female
            ? { ...base.portraitVariants?.female, ...overlay.portraitVariants.female }
            : base.portraitVariants?.female,
        }
      : base.portraitVariants,
  };
}

function readOverlayString(value: unknown, label: string): string {
  if (typeof value !== 'string') {
    throw new Error(`${label} must be a string`);
  }
  return normalizeInlineText(value);
}

function normalizeOverlayGender(value: string, label: string): Gender {
  if (GENDERS.includes(value as Gender)) return value as Gender;
  throw new Error(`${label} must be one of: ${GENDERS.join(', ')}`);
}

function normalizeOverlayWorld(value: string, label: string): World {
  const normalized = normalizeInlineText(value);
  if (normalized === '玄') return '玄天界';
  if (normalized === '仙') return '仙界';
  if (WORLDS.includes(normalized as World)) return normalized as World;
  throw new Error(`${label} must be one of: ${WORLDS.join(', ')}, 玄, 仙`);
}

function normalizeOverlayRealmTier(value: string, label: string): RealmTier {
  if (REALM_TIERS.includes(value as RealmTier)) return value as RealmTier;
  throw new Error(`${label} must be one of: ${REALM_TIERS.join(', ')}`);
}

function extractFields(content: string): Record<string, string[]> {
  const fields: Record<string, string[]> = {};
  const labelPattern = new RegExp(
    [
      `(?:^|\\n|[ \\t]+|[-·*#][ \\t]*)(?:[-·*# \\t]*)(?:\\*\\*)?(${labelPatternSource})(?:\\*\\*)?\\s*[:：]\\s*`,
      `(?:^|\\n)[ \\t]*(?:#{1,6}[ \\t]*)?(?:[-·][ \\t]*)?(?:\\*\\*)?(${sectionHeadingPatternSource})(?:\\*\\*)?[ \\t]*$`,
      `(?:^|\\n|[ \\t]+|[-·*#][ \\t]*)(?:[-·*# \\t]*)(?:\\*\\*)?(${genericBoundaryLabelPatternSource})(?:\\*\\*)?\\s*[:：]\\s*`,
    ].join('|'),
    'gm',
  );
  const labelSource = maskBracketedText(content);
  const matches = [...labelSource.matchAll(labelPattern)];

  for (let index = 0; index < matches.length; index += 1) {
    const match = matches[index];
    const label = match?.[1] ?? match?.[2] ?? match?.[3];
    if (!label) continue;
    const fieldName = fieldAliases.get(label);
    if (!fieldName) continue;

    const start = (match.index ?? 0) + match[0].length;
    const end = matches[index + 1]?.index ?? content.length;
    const value = normalizeFieldValue(content.slice(start, end), fieldName);
    if (!value) continue;
    fields[fieldName] = [...(fields[fieldName] ?? []), value];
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
    .replace(inlineBoundaryPattern, '')
    .replace(/\(.+\)$/, '')
    .replace(/（.+）$/, '')
    .replace(/^(血神·)/, '')
    .replace(/(宫主|掌教|长老)$/, '')
    .trim();
}

function splitAliases(value: string): string[] {
  return value
    .split(/[、,，;；|\/／]/)
    .map(normalizeInlineText)
    .filter(Boolean);
}

function uniqueStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const value of values) {
    if (seen.has(value)) continue;
    seen.add(value);
    result.push(value);
  }

  return result;
}

function normalizeGender(value: string): Gender {
  if (/男/.test(value)) return '男';
  if (/女/.test(value)) return '女';
  return '未知';
}

function normalizeWorld(explicitWorld: string, comment: string, realm: string, content: string): World {
  if (explicitWorld === '玄' || /玄天界/.test(explicitWorld)) return '玄天界';
  if (explicitWorld === '仙' || /仙界/.test(explicitWorld)) return '仙界';
  if (explicitWorld === '未知') return '未知';
  if (/仙界/.test(comment) || /真仙|金仙|玄仙|仙帝|超脱/.test(realm)) return '仙界';
  if (/玄天界/.test(comment) || /炼气|筑基|金丹|元婴|化神|炼虚|合体|大乘|渡劫|凡人|[一二三四五六七八九]阶|妖兵|妖将|大妖|妖王|妖皇|妖尊|妖圣|妖帝|妖祖/.test(realm)) return '玄天界';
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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizeFieldValue(value: string, fieldName?: ParsedFieldName): string {
  const withoutMarkup = normalizeText(value)
    .replace(/^\s*[-·]\s*/gm, '')
    .replace(/\*\*/g, '');
  const withoutRealmNotes = fieldName === '境界' ? removeBracketedText(withoutMarkup) : withoutMarkup;

  const normalized = withoutRealmNotes
    .replace(inlineBoundaryPattern, '')
    .trim();

  return fieldName === '境界' ? normalizeRealmValue(normalized) : normalized;
}

function normalizeRealmValue(value: string): string {
  return removeBracketedText(value).replace(/\s+/g, '').trim();
}

function removeBracketedText(value: string): string {
  return value
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/[\[【][^\]】]*[\]】]/g, '');
}

function maskBracketedText(value: string): string {
  return value
    .replace(/[（(][^）)]*[）)]/g, (match) => ' '.repeat(match.length))
    .replace(/[\[【][^\]】]*[\]】]/g, (match) => ' '.repeat(match.length));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ---------------------------------------------------------------------------
// Affiliation extraction from world-book entries
// ---------------------------------------------------------------------------

const keyPersonCommentPattern = /(仙界关键人物|玄天界关键人物)/;
const factionListCommentPattern = /玄天界主要势力/;

/**
 * Parse 仙界关键人物 / 玄天界关键人物 entries to build a character→faction map.
 * Format example:
 *   ## 广寒宫（女修圣地）
 *   - 宫主·瑶汐：大乘后期…
 *   - 圣女·萧曦月：…
 */
export function extractAffiliationMap(entries: RawEntry[]): AffiliationMap {
  const map: AffiliationMap = {};
  const keyPersonEntries = entries.filter((e) => keyPersonCommentPattern.test(e.comment ?? ''));
  const knownFactions = extractKnownFactions(entries);

  for (const entry of keyPersonEntries) {
    const content = entry.content ?? '';
    let currentFaction = '';

    for (const line of content.split(/\n/)) {
      const trimmed = line.trim();

      // Match section headers like: ## 广寒宫（女修圣地）  or  ## 散修天骄关键人物
      const headerMatch = trimmed.match(/^#{1,3}\s*(.+?)\s*$/);
      if (headerMatch) {
        currentFaction = normalizeKeyPersonHeaderFaction(headerMatch[1], knownFactions);
        continue;
      }

      // Match character lines like: - 宫主·瑶汐：…  or  - 瑶汐（女）：…
      const charMatch = trimmed.match(
        /^[-·*]\s*(?:[^：:·]+·)?([\u3400-\u9fff\w]+?)(?:[（(][^）)]*[）)])?\s*[：:]/,
      );
      if (charMatch?.[1]) {
        const charName = normalizeInlineText(charMatch[1]);
        const lineAffiliations = currentFaction ? [currentFaction] : findKnownFactionsInText(trimmed, knownFactions);
        if (charName) {
          addMappedAffiliations(map, charName, lineAffiliations);
        }
      }
    }
  }

  return map;
}

export function extractGenderMap(entries: RawEntry[]): GenderMap {
  const map: GenderMap = {};
  const keyPersonEntries = entries.filter((e) => keyPersonCommentPattern.test(e.comment ?? ''));

  for (const entry of keyPersonEntries) {
    const content = entry.content ?? '';

    for (const line of content.split(/\n/)) {
      const trimmed = line.trim();
      const charMatch = trimmed.match(
        /^[-·*]\s*(?:[^：:·]+·)?([\u3400-\u9fff\w]+?)(?:[（(]([^）)]*)[）)])?\s*[：:]/,
      );
      const charName = charMatch?.[1] ? normalizeInlineText(charMatch[1]) : '';
      const gender = normalizeGender(charMatch?.[2] ?? '');
      if (charName && gender !== '未知') {
        map[charName] = gender;
      }
    }
  }

  return map;
}

/**
 * Extract known faction names from 玄天界主要势力与组织 plus static faction names.
 * Format: - [广寒宫: 北冥雪原宗门…]
 */
export function extractKnownFactions(entries: RawEntry[]): string[] {
  const factions = new Set<string>(KNOWN_FACTIONS_STATIC);
  const factionEntries = entries.filter((e) => factionListCommentPattern.test(e.comment ?? ''));

  for (const entry of factionEntries) {
    const content = entry.content ?? '';
    const matches = content.matchAll(/\[([^:：\]]+)[：:]/g);
    for (const match of matches) {
      const name = normalizeInlineText(match[1]);
      if (name) factions.add(name);
    }
  }

  return [...factions].sort((a, b) => b.length - a.length);
}

/** Title/position suffixes that follow a faction name */
const positionSuffixes = /(?:之主|宗主|宫主|掌门|掌教|阁主|门主|圣女|佛女|长老|大长老|太上长老|首座|执法长老|传功长老|外交长老|刑罚长老|大师姐|小师妹|弟子|内门弟子|外门弟子|亲传|大小姐|侍女|贴身侍女|理事|执事|外务执事|公主|圣子|帝女|女王|王女|少主|族长|大祭司|统领|监军|国主|皇帝|太后|大帝|神女|神将|仙官|宗主亲传|圣魂女|谷主|总楼主|堂主)$/;

/**
 * Clean up a raw affiliation string to extract just the faction name.
 * Priority: match known faction → strip position suffix → take first segment → truncate.
 */
export function cleanupAffiliation(raw: string, knownFactions: string[]): string {
  return cleanupAffiliations(raw, knownFactions)[0] ?? '';
}

export function cleanupAffiliations(raw: string, knownFactions: string[]): string[] {
  if (!raw) return [];
  const found: string[] = [];

  // Split by common delimiters
  const segments = raw.split(/[，,、。；;（(\/／+]/);
  const firstSegment = segments[0].trim();

  // 1. Try to find a known faction name in any segment (prioritize first)
  for (const segment of segments) {
    const trimmed = segment.trim();
    for (const faction of knownFactions) {
      if (trimmed.includes(faction)) {
        found.push(faction);
      }
    }
  }
  if (found.length > 0) return uniqueStrings(found);

  // 2. Try to strip position suffixes from first segment
  const stripped = firstSegment.replace(positionSuffixes, '');
  if (stripped !== firstSegment && stripped.length >= 2) {
    if (stripped.length <= 8) {
      return [stripped];
    }
  }

  // 3. Try broader suffix stripping (e.g., 最高领袖, 现任宫主)
  const broadStripped = firstSegment.replace(/(?:最高领袖|现任宫主|首席大弟子|执剑神将|掌灯小仙官|内门弟子|外门弟子|护宗神兽|天骄|长老之一)$/, '');
  if (broadStripped !== firstSegment && broadStripped.length >= 2 && broadStripped.length <= 8) {
    return [broadStripped];
  }

  // 4. Check if it contains 散修
  if (/散修/.test(raw)) {
    return ['散修'];
  }

  // 5. If the first segment is short enough, use it as-is
  if (firstSegment.length <= 10) {
    return [firstSegment];
  }

  // 6. Last resort: truncate to first segment but cap length
  return [firstSegment.slice(0, 10)];
}

function addMappedAffiliations(map: AffiliationMap, name: string, affiliations: string[]): void {
  const normalized = affiliations.map(normalizeInlineText).filter(Boolean);
  if (normalized.length === 0) return;
  map[name] = uniqueStrings([...(map[name] ?? []), ...normalized]);
}

function normalizeKeyPersonHeaderFaction(rawHeader: string, knownFactions: string[]): string {
  const headerText = normalizeInlineText(rawHeader)
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/关键人物/g, '')
    .replace(/[：:].*/g, '')
    .trim();

  if (/随机相遇指令/.test(headerText) || /^(玄天界|仙界)$/.test(headerText)) {
    return '';
  }

  const known = findKnownFactionsInText(headerText, knownFactions);
  if (known[0]) return known[0];
  if (/散修/.test(headerText)) return '散修';

  return '';
}

function findKnownFactionsInText(text: string, knownFactions: string[]): string[] {
  const found: string[] = [];
  for (const faction of knownFactions) {
    if (text.includes(faction)) {
      found.push(faction);
    }
  }
  return uniqueStrings(found);
}

function isKnownAffiliation(value: string, knownFactions: string[]): boolean {
  return knownFactions.includes(value);
}

function splitAffiliationList(value: string): string[] {
  return uniqueStrings(
    value
      .split(/[、,，;；/／+]/)
      .map(normalizeInlineText)
      .filter(Boolean),
  );
}

function formatAffiliations(affiliations: string[]): string {
  return affiliations.join('、');
}
