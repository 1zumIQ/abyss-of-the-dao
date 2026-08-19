import vm from 'node:vm';

import type { CharacterRecord } from '@daoyuan/catalog/character/domain';
import {
  imageIndexSchemaV2,
  type ImageIndexV2,
  type ImageV2,
} from '@daoyuan/catalog/images';
import type { ConcreteVersionKey } from '@daoyuan/catalog/versioning';
import validator from 'validator';
import { z } from 'zod';

import { decodeSourceRegexScripts } from '../source/source-json';

export const PORTRAIT_TYPES = ['default', 'female', 'special'] as const;
export type PortraitType = (typeof PORTRAIT_TYPES)[number];

export type SourcePortraitMap = Record<string, string[]>;
export type SourcePortraits = Record<PortraitType, SourcePortraitMap>;
export type SourcePortraitOverrideMap = Record<string, string[] | null>;
export type SourcePortraitOverrides = Partial<Record<PortraitType, SourcePortraitOverrideMap>>;
export type SourcePortraitHistory = Partial<Record<PortraitType, SourcePortraitMap>>;

export interface SourcePortraitEntry {
  version: ConcreteVersionKey;
  name: string;
  portraitType: PortraitType;
  index: number;
  sourceUrl: string;
}

export type SourceImage = ImageV2;
export type SourceImageMap = Record<string, SourceImage[]>;

export interface SourceImageEntry extends SourceImage {
  version: ConcreteVersionKey;
  name: string;
  index: number;
  sourceUrl: string;
}

const legacyImageMapSchema = z.record(z.string(), z.string());
const PORTRAIT_URL_SEPARATOR = /[|｜]/u;

function ownValue<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

function setOwnValue<T>(record: Record<string, T>, key: string, value: T): void {
  Object.defineProperty(record, key, {
    configurable: true,
    enumerable: true,
    writable: true,
    value,
  });
}

function normalizeInlineText(value: string): string {
  return value.replace(/\s+/gu, ' ').trim();
}

function isAbsoluteHttpUrl(value: string): boolean {
  return validator.isURL(value, {
    protocols: ['http', 'https'],
    require_protocol: true,
    require_valid_protocol: true,
    require_host: true,
    allow_protocol_relative_urls: false,
  });
}

export function parsePortraitUrl(value: unknown, label: string): string {
  if (typeof value !== 'string') {
    throw new Error(`${label} must be a string`);
  }
  const url = value.trim();
  if (!url || !isAbsoluteHttpUrl(url)) {
    throw new Error(`${label} must be an absolute HTTP(S) URL`);
  }
  return url;
}

function assertUniqueUrls(urls: readonly string[], label: string): void {
  const seen = new Set<string>();
  for (const [index, url] of urls.entries()) {
    if (seen.has(url)) {
      throw new Error(`${label}[${index}] duplicates an earlier URL`);
    }
    seen.add(url);
  }
}

export function parsePortraitUrlArray(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`${label} must be a non-empty array of absolute HTTP(S) URLs`);
  }
  const urls = value.map((item, index) => {
    if (typeof item === 'string' && PORTRAIT_URL_SEPARATOR.test(item)) {
      throw new Error(`${label}[${index}] must contain one URL, not a delimited list`);
    }
    return parsePortraitUrl(item, `${label}[${index}]`);
  });
  assertUniqueUrls(urls, label);
  return urls;
}

export function parseDelimitedPortraitUrls(value: unknown, label: string): string[] {
  if (typeof value !== 'string') {
    throw new Error(`${label} must be a string`);
  }
  const urls = value
    .split(PORTRAIT_URL_SEPARATOR)
    .map((item, index) => parsePortraitUrl(item, `${label}[${index}]`));
  assertUniqueUrls(urls, label);
  return urls;
}

export function emptySourcePortraits(): SourcePortraits {
  return {
    default: {},
    female: {},
    special: {},
  };
}

export function decodeImagesJson(
  value: unknown,
  label = 'images.json',
): ImageIndexV2 {
  const parsed = imageIndexSchemaV2.safeParse(value);
  if (!parsed.success) {
    throw new Error(`${label} must be a valid ImageIndex v2 document`, {
      cause: parsed.error,
    });
  }
  return parsed.data;
}

export function sourcePortraitsToImages(portraits: SourcePortraits): SourceImageMap {
  const images: SourceImageMap = {};
  for (const portraitType of PORTRAIT_TYPES) {
    for (const [name, urls] of Object.entries(portraits[portraitType])) {
      const target = ownValue(images, name) ?? [];
      for (const url of urls) {
        target.push({ url, theme: portraitType, tags: [] });
      }
      setOwnValue(images, name, target);
    }
  }
  return images;
}

export function projectSourceImagesToPortraits(images: SourceImageMap): SourcePortraits {
  const portraits = emptySourcePortraits();
  for (const [name, entries] of Object.entries(images)) {
    for (const image of entries) {
      const portraitType: PortraitType = image.theme === 'female'
        ? 'female'
        : image.theme === 'special'
          ? 'special'
          : 'default';
      const target = ownValue(portraits[portraitType], name) ?? [];
      target.push(image.url);
      setOwnValue(portraits[portraitType], name, target);
    }
  }
  return portraits;
}

export function characterImagesFromIndex(index: ImageIndexV2): SourceImageMap {
  return Object.fromEntries(
    Object.entries(index.data.entities)
      .filter(([, entity]) => entity.type === 'character')
      .map(([name, entity]) => [name, entity.images.map((image) => ({ ...image }))]),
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

function normalizeLegacyEntry(name: string, sourceUrl: string): readonly [string, string] {
  let normalizedName = normalizeInlineText(name);
  let normalizedUrl = sourceUrl.trim();
  const protocolSuffix = normalizedName.match(/:(https?)$/iu);

  if (protocolSuffix && normalizedUrl.startsWith('//')) {
    normalizedName = normalizedName.slice(0, -protocolSuffix[0].length);
    normalizedUrl = `${protocolSuffix[1]?.toLowerCase()}:${normalizedUrl}`;
  } else if (normalizedUrl.startsWith('//')) {
    normalizedUrl = `https:${normalizedUrl}`;
  }

  return [normalizedName, normalizedUrl];
}

function extractLegacyDeclaration(
  source: string,
  declarationName: string,
  optional: boolean,
): SourcePortraitMap {
  const startToken = `const ${declarationName} =`;
  const declarationStart = source.indexOf(startToken);
  if (declarationStart === -1) {
    if (optional) return {};
    throw new Error(`Cannot find const ${declarationName}`);
  }

  const objectStart = source.indexOf('{', declarationStart);
  if (objectStart === -1) {
    throw new Error(`Cannot find object literal for ${declarationName}`);
  }

  const objectLiteral = sliceBalancedObject(source, objectStart);
  const evaluated = vm.runInNewContext(`(${objectLiteral})`, {}, { timeout: 1_000 }) as unknown;
  const parsed = legacyImageMapSchema.safeParse(evaluated);
  if (!parsed.success) {
    throw new Error(`${declarationName} did not evaluate to a string record`, {
      cause: parsed.error,
    });
  }

  const result: SourcePortraitMap = {};
  for (const [rawName, rawUrl] of Object.entries(parsed.data)) {
    const [name, sourceUrl] = normalizeLegacyEntry(rawName, rawUrl);
    if (!name) {
      throw new Error(`${declarationName} contains an empty character name`);
    }
    if (Object.hasOwn(result, name)) {
      throw new Error(`${declarationName} contains duplicate normalized character name: ${name}`);
    }
    setOwnValue(result, name, parseDelimitedPortraitUrls(sourceUrl, `${declarationName}.${name}`));
  }
  return result;
}

function getMvuStatusScript(source: unknown, label: string): string {
  const script = decodeSourceRegexScripts(source).find(
    (item) => item.scriptName === 'MVU状态栏',
  );
  if (typeof script?.replaceString !== 'string') {
    throw new Error(`${label} is missing enabled MVU状态栏 replaceString`);
  }
  return script.replaceString;
}

export function decodeLegacySourcePortraits(
  source: unknown,
  label = 'source.json',
): SourcePortraits {
  const script = getMvuStatusScript(source, label);
  return {
    default: extractLegacyDeclaration(script, 'charPortraits', false),
    female: extractLegacyDeclaration(script, 'charPortraitsFemale', true),
    special: {},
  };
}

export function discoverSourceImages(input: Readonly<{
  imageDiscovery: 'legacy' | 'images-json';
  source: unknown;
  sourceLabel: string;
  imagesJson?: unknown;
  imagesLabel?: string;
}>): SourceImageMap {
  if (input.imageDiscovery === 'legacy') {
    return sourcePortraitsToImages(decodeLegacySourcePortraits(input.source, input.sourceLabel));
  }
  if (input.imagesJson === undefined) {
    throw new Error(`${input.imagesLabel ?? 'images.json'} is required`);
  }
  return characterImagesFromIndex(decodeImagesJson(
    input.imagesJson,
    input.imagesLabel ?? 'images.json',
  ));
}

function replaceImageTheme(
  images: SourceImageMap,
  theme: PortraitType,
  name: string,
  urls: readonly string[] | null,
): void {
  const current = ownValue(images, name) ?? [];
  const insertionIndex = current.findIndex((image) => image.theme === theme);
  const retained = current.filter((image) => image.theme !== theme);
  if (urls) {
    retained.splice(
      insertionIndex === -1 ? retained.length : insertionIndex,
      0,
      ...urls.map((url) => ({ url, theme, tags: [] })),
    );
  }
  if (retained.length > 0) setOwnValue(images, name, retained);
  else delete images[name];
}

export function applySourceImageOverrides(
  images: SourceImageMap,
  overrides: SourcePortraitOverrides = {},
): SourceImageMap {
  const result = Object.fromEntries(
    Object.entries(images).map(([name, entries]) => [
      name,
      entries.map((image) => ({ ...image, tags: [...image.tags] })),
    ]),
  );
  for (const portraitType of PORTRAIT_TYPES) {
    for (const [name, urls] of Object.entries(overrides[portraitType] ?? {})) {
      replaceImageTheme(result, portraitType, name, urls);
    }
  }
  return result;
}

export function appendSourceImageHistory(
  images: SourceImageMap,
  history: SourcePortraitHistory = {},
): SourceImageMap {
  const result = applySourceImageOverrides(images);
  for (const portraitType of PORTRAIT_TYPES) {
    for (const [name, urls] of Object.entries(history[portraitType] ?? {})) {
      const target = ownValue(result, name) ?? [];
      // History only fills missing assets. When upstream reclassifies an existing
      // URL, keep its current metadata instead of reintroducing the old theme.
      const seen = new Set(target.map((image) => image.url));
      for (const url of urls) {
        if (seen.has(url)) continue;
        target.push({ url, theme: portraitType, tags: [] });
        seen.add(url);
      }
      setOwnValue(result, name, target);
    }
  }
  return result;
}

export function applySourcePortraitOverrides(
  portraits: SourcePortraits,
  overrides: SourcePortraitOverrides = {},
): SourcePortraits {
  const result: SourcePortraits = {
    default: { ...portraits.default },
    female: { ...portraits.female },
    special: { ...portraits.special },
  };

  for (const portraitType of PORTRAIT_TYPES) {
    for (const [name, urls] of Object.entries(overrides[portraitType] ?? {})) {
      if (urls === null) {
        delete result[portraitType][name];
      } else {
        setOwnValue(result[portraitType], name, [...urls]);
      }
    }
  }
  return result;
}

export function appendSourcePortraitHistory(
  portraits: SourcePortraits,
  history: SourcePortraitHistory = {},
): SourcePortraits {
  const result: SourcePortraits = {
    default: { ...portraits.default },
    female: { ...portraits.female },
    special: { ...portraits.special },
  };

  for (const portraitType of PORTRAIT_TYPES) {
    for (const [name, urls] of Object.entries(history[portraitType] ?? {})) {
      const target = [...(ownValue(result[portraitType], name) ?? [])];
      appendUniqueUrls(target, urls);
      setOwnValue(result[portraitType], name, target);
    }
  }
  return result;
}

type CharacterPortraitIdentity = Pick<CharacterRecord, 'name' | 'aliases'>;

function appendUniqueUrls(target: string[], urls: readonly string[]): void {
  const seen = new Set(target);
  for (const url of urls) {
    if (seen.has(url)) continue;
    seen.add(url);
    target.push(url);
  }
}

export function resolveSourcePortraitCharacterNames(
  portraits: SourcePortraits,
  characters: readonly CharacterPortraitIdentity[],
  label = 'source portraits',
): SourcePortraits {
  const exactNames = new Set<string>();
  const aliasNames = new Map<string, Set<string>>();

  for (const character of characters) {
    if (exactNames.has(character.name)) {
      throw new Error(`${label} cannot resolve duplicate character name: ${character.name}`);
    }
    exactNames.add(character.name);
    for (const alias of character.aliases) {
      const candidates = aliasNames.get(alias) ?? new Set<string>();
      candidates.add(character.name);
      aliasNames.set(alias, candidates);
    }
  }

  const result = emptySourcePortraits();
  for (const portraitType of PORTRAIT_TYPES) {
    const source = portraits[portraitType];

    // Canonical entries define the leading order. Alias-only entries may then
    // contribute additional images without duplicating the same source URL.
    for (const [name, urls] of Object.entries(source)) {
      if (!exactNames.has(name)) continue;
      const target = ownValue(result[portraitType], name) ?? [];
      appendUniqueUrls(target, urls);
      setOwnValue(result[portraitType], name, target);
    }

    for (const [name, urls] of Object.entries(source)) {
      if (exactNames.has(name)) continue;
      const candidates = aliasNames.get(name);
      if (!candidates || candidates.size === 0) {
        throw new Error(`${label}.${portraitType} references unknown character: ${name}`);
      }
      if (candidates.size > 1) {
        throw new Error(
          `${label}.${portraitType} alias ${name} is ambiguous: ${
            [...candidates].join(', ')
          }`,
        );
      }
      const canonicalName = [...candidates][0];
      if (!canonicalName) {
        throw new Error(`${label}.${portraitType} cannot resolve alias: ${name}`);
      }
      const target = ownValue(result[portraitType], canonicalName) ?? [];
      appendUniqueUrls(target, urls);
      setOwnValue(result[portraitType], canonicalName, target);
    }
  }

  return result;
}

export function flattenSourcePortraits(
  version: ConcreteVersionKey,
  portraits: SourcePortraits,
): SourcePortraitEntry[] {
  return PORTRAIT_TYPES.flatMap((portraitType) => (
    Object.entries(portraits[portraitType]).flatMap(([name, urls]) => (
      urls.map((sourceUrl, index) => ({
        version,
        name,
        portraitType,
        index,
        sourceUrl,
      }))
    ))
  ));
}

export function resolveSourceImageCharacterNames(
  images: SourceImageMap,
  characters: readonly CharacterPortraitIdentity[],
  label = 'source images',
): SourceImageMap {
  const exactNames = new Set<string>();
  const aliasNames = new Map<string, Set<string>>();
  for (const character of characters) {
    if (exactNames.has(character.name)) {
      throw new Error(`${label} cannot resolve duplicate character name: ${character.name}`);
    }
    exactNames.add(character.name);
    for (const alias of character.aliases) {
      const candidates = aliasNames.get(alias) ?? new Set<string>();
      candidates.add(character.name);
      aliasNames.set(alias, candidates);
    }
  }

  const result: SourceImageMap = {};
  const append = (name: string, entries: readonly SourceImage[]) => {
    const target = ownValue(result, name) ?? [];
    const seen = new Set(target.map((image) => JSON.stringify(image)));
    for (const image of entries) {
      const key = JSON.stringify(image);
      if (seen.has(key)) continue;
      target.push({ ...image, tags: [...image.tags] });
      seen.add(key);
    }
    setOwnValue(result, name, target);
  };

  for (const [name, entries] of Object.entries(images)) {
    if (exactNames.has(name)) append(name, entries);
  }
  for (const [name, entries] of Object.entries(images)) {
    if (exactNames.has(name)) continue;
    const candidates = aliasNames.get(name);
    if (!candidates || candidates.size === 0) {
      throw new Error(`${label} references unknown character: ${name}`);
    }
    if (candidates.size > 1) {
      throw new Error(`${label} alias ${name} is ambiguous: ${[...candidates].join(', ')}`);
    }
    const canonicalName = [...candidates][0];
    if (!canonicalName) throw new Error(`${label} cannot resolve alias: ${name}`);
    append(canonicalName, entries);
  }
  return result;
}

export function flattenSourceImages(
  version: ConcreteVersionKey,
  images: SourceImageMap,
): SourceImageEntry[] {
  return Object.entries(images).flatMap(([name, entries]) => (
    entries.map((image, index) => ({
      ...image,
      version,
      name,
      index,
      sourceUrl: image.url,
    }))
  ));
}
