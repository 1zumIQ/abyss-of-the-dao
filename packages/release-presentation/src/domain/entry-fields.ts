import type { RegexPlacementV1 } from '@daoyuan/domain/entry-content/kind-content';
import { translate, type Locale } from '@daoyuan/i18n/core';
import { jsonPointerSegments } from '@daoyuan/schema/json-pointer';

import { contentPresentationMessages } from './content-presentation-messages';
import { regexPlacementLabel } from './regex-facts';
import { worldbookPositionLabels } from './worldbook-positions';

type FieldKey = Extract<keyof typeof contentPresentationMessages.en, `entry.${string}` | `effect.${string}` | `package.${string}`>;

/** The fields of a package and of every entry kind that readers know by name. They share no path with two meanings. */
const FIELD_KEYS: ReadonlyMap<string, FieldKey> = new Map([
  ['type', 'entry.type'],
  ['displayName', 'entry.name'],
  ['images', 'entry.images'],
  ['injection/beautyRankings', 'entry.beautyRankings'],
  ['injection/automaticEncounters', 'entry.automaticEncounters'],
  ['worldbook/keys', 'entry.keys'],
  ['worldbook/secondary_keys', 'entry.secondaryKeys'],
  ['worldbook/comment', 'entry.comment'],
  ['worldbook/content', 'entry.content'],
  ['worldbook/enabled', 'entry.enabled'],
  ['worldbook/constant', 'entry.constant'],
  ['worldbook/selective', 'entry.selective'],
  ['worldbook/insertion_order', 'entry.order'],
  ['worldbook/extensions/position', 'entry.position'],
  ['worldbook/extensions/depth', 'entry.depth'],
  ['worldbook/extensions/probability', 'entry.probability'],
  ['worldbook/extensions/useProbability', 'entry.useProbability'],
  ['worldbook/extensions/exclude_recursion', 'entry.excludeRecursion'],
  ['worldbook/extensions/prevent_recursion', 'entry.preventRecursion'],
  ['scriptName', 'entry.name'],
  ['findRegex', 'entry.find'],
  ['replaceString', 'entry.replace'],
  ['placement', 'entry.placement'],
  ['disabled', 'entry.disabled'],
  ['markdownOnly', 'effect.display'],
  ['promptOnly', 'effect.prompt'],
  ['runOnEdit', 'entry.runOnEdit'],
  ['minDepth', 'entry.minDepth'],
  ['maxDepth', 'entry.maxDepth'],
  ['trimStrings', 'entry.trim'],
  ['name', 'entry.name'],
  ['enabled', 'entry.enabled'],
  ['content', 'entry.code'],
  ['info', 'entry.info'],
  ['button', 'entry.buttons'],
  ['data', 'entry.data'],
  ['version', 'package.version'],
  ['summary', 'package.summary'],
  ['tags', 'package.tags'],
  ['openingPresets', 'package.openingPresets'],
  ['ordering', 'package.openingPresets'],
]);

type SourceLanguage = 'ejs' | 'javascript' | 'html' | 'json';

/** The fields whose text is code, with its language. */
const TEXT_LANGUAGES: ReadonlyMap<string, SourceLanguage> = new Map([
  ['worldbook/content', 'ejs'],
  ['content', 'javascript'],
  ['replaceString', 'html'],
]);

/** Longer values read as text of their own, not beside a field's name. */
const INLINE_VALUE_LENGTH = 80;

/** The name of the field a JSON Pointer reaches into, or the member it ends at when the field has none. */
export function entryFieldLabel(pointer: string, locale: Locale): string {
  const segments = jsonPointerSegments(pointer);
  for (let length = segments.length; length > 0; length -= 1) {
    const key = FIELD_KEYS.get(segments.slice(0, length).join('/'));
    if (key) return translate(contentPresentationMessages, locale, key);
  }
  return segments.at(-1) ?? '/';
}

/** Whether readers know the field at this exact path by name. */
export function isNamedEntryField(pointer: string): boolean {
  return FIELD_KEYS.has(jsonPointerSegments(pointer).join('/'));
}

/** How a switch reads. */
export function switchLabel(on: boolean, locale: Locale): string {
  return translate(contentPresentationMessages, locale, on ? 'value.on' : 'value.off');
}

/** The fields that hold a list, whose items a pointer may name one by one. */
const LIST_FIELD_ITEM = /^(worldbook\/keys|worldbook\/secondary_keys|placement|trimStrings)\/(?:-|\d+)$/;

type EntryFieldValue = Readonly<{
  /** The value in a few words beside its field; null for one too long or too structured to read there. */
  phrase: string | null;
  /** The value whole, as code or text of its own. */
  source: string;
  language?: SourceLanguage;
}>;

/** Text as a JSON string whose invisible characters are written out. */
function quoted(text: string): string {
  return JSON.stringify(text).replace(/[^\S ]|\p{C}/gu, (character) => (
    Array.from({ length: character.length }, (_, at) => `\\u${character.charCodeAt(at).toString(16).padStart(4, '0')}`).join('')
  ));
}

/** Text as it is, or quoted when a reader could not tell it from another value: from none, a list, or a text spaced otherwise. */
function plainText(text: string, none: string, inList: boolean): string {
  const ambiguous = text === '' || text === none || text !== text.trim() || /^"|  |[^\S ]|\p{C}/u.test(text) || (inList && /[,、]/.test(text));
  return ambiguous ? quoted(text) : text;
}

function noneLabel(locale: Locale): string {
  return translate(contentPresentationMessages, locale, 'value.none');
}

/** A list in one phrase. */
export function listPhrase(items: readonly string[], locale: Locale): string {
  const none = noneLabel(locale);
  return items.map((item) => plainText(item, none, true)).join(locale === 'zh' ? '、' : ', ') || none;
}

/** A placement of unparsed JSON; a code Tavern has no text for shows itself. */
function placementLabel(placement: number, locale: Locale): string {
  return `placement.${placement}` in contentPresentationMessages.en
    ? regexPlacementLabel(placement as RegexPlacementV1, locale)
    : String(placement);
}

/**
 * A field's value as its reader knows it. A named field reads in words, and
 * any other as JSON, so that two different values never read the same.
 */
export function entryFieldValue(pointer: string, value: unknown, locale: Locale): EntryFieldValue {
  const pointed = jsonPointerSegments(pointer).join('/');
  const path = LIST_FIELD_ITEM.exec(pointed)?.[1] ?? pointed;
  const language = TEXT_LANGUAGES.get(path);
  const text = typeof value === 'string';
  const source = text ? value : JSON.stringify(value, null, 2);
  const inline = (phrase: string | null): EntryFieldValue => ({
    phrase: phrase !== null && phrase.length <= INLINE_VALUE_LENGTH ? phrase : null,
    source,
    language: text ? language : 'json',
  });
  if (!FIELD_KEYS.has(path)) return inline(typeof value === 'object' && value !== null ? null : text ? quoted(value) : source);
  if (value === '') return inline(noneLabel(locale));
  if (typeof value === 'boolean') return inline(switchLabel(value, locale));
  if (value === null && (path === 'minDepth' || path === 'maxDepth')) {
    return inline(translate(contentPresentationMessages, locale, 'depth.unlimited'));
  }
  if (typeof value === 'number') {
    if (path === 'placement') return inline(placementLabel(value, locale));
    if (path === 'worldbook/extensions/position') return inline(worldbookPositionLabels(locale)[value] ?? source);
    return inline(path === 'worldbook/extensions/probability' ? `${value}%` : source);
  }
  if (text) return inline(language !== undefined || value.includes('\n') ? null : plainText(value, noneLabel(locale), path !== pointed));
  if (Array.isArray(value)) {
    if (value.every((item) => typeof item === 'string')) return inline(listPhrase(value, locale));
    if (path === 'placement' && value.every((item) => typeof item === 'number')) {
      return inline(listPhrase(value.map((item) => placementLabel(item, locale)), locale));
    }
  }
  return inline(null);
}
