/* ImageResponse JSX renders raw img elements, not next/image components. */
import 'server-only';

import * as Effect from 'effect/Effect';
import React from 'react';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import { characterPrimaryPortraitFor, displayRealmLabel } from '@daoyuan/content/character/domain';
import { normalizeTypography } from '@daoyuan/content/terms/markdown-text/typography';
import { normalizeVersionKey, type VersionKey } from '@daoyuan/content/versioning';
import {
  DEFAULT_LOCALE,
  parseLocale,
  translate,
  type Locale,
  type MessageParameters,
} from '@daoyuan/i18n/core';
import {
  SHARE_OG_IMAGE_SIZE,
  SHARE_OG_LOCALE_PARAM,
  normalizeShareId,
  normalizeShareLandingPayload,
  shareQueryPayload,
  type ShareLandingPayload,
} from '@daoyuan/sharing/domain';
import { portStep } from '@daoyuan/effect-kit/ports';
import { FAILURE_ID_HEADER } from '@daoyuan/monitoring/failure-reference';
import { runPromise } from '@daoyuan/effect-kit/run';
import { storedShare, type ShareReader, type SharePayload } from '@daoyuan/sharing/server';
import { ogMessages } from './messages';

export type ImageResponseFont = {
  name: string;
  data: ArrayBuffer;
  weight: 400 | 700 | 900;
  style: 'normal';
};
type ImageResponseOptions = {
  width: number;
  height: number;
  fonts?: ImageResponseFont[];
  headers?: Record<string, string>;
};
type ImageResponseLike = new (element: React.ReactElement, options: ImageResponseOptions) => Response;
type FragmentLine = {
  kind: 'heading' | 'quote' | 'list' | 'text';
  text: string;
  role: 'selected' | 'before' | 'after';
  visualLineLimit?: number;
};
type FragmentContext = {
  before: string[];
  after: string[];
};
type FragmentInlineSegment = {
  text: string;
  strong?: boolean;
  code?: boolean;
};
type FragmentVisualLine = {
  segments: FragmentInlineSegment[];
  indentPx: number;
  widthPx: number;
  contentWidthPx: number;
};
type FragmentLineLayout = {
  fontSize: number;
  lineHeight: number;
  visualLineHeight: number;
  height: number;
  visualLines: FragmentVisualLine[];
};
type SelectedFragmentLayout = {
  lines: FragmentLine[];
  height: number;
  contentHeight: number;
  contentBudgetHeight: number;
};
type OgMessageLayout = {
  lineCount: number;
  maxWidthPx: number;
  height: number;
  contentHeight: number;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  visualLineHeight: number;
  visualLines: FragmentVisualLine[];
};
type OgTag = {
  value: string;
  color: string;
  limit: number;
};
/**
 * App bindings for the share OG image: subject lookup, deployment origin,
 * fonts, branding and response cache headers stay with the composing App.
 */
export type ShareOgHandlerOptions = {
  store: ShareReader;
  ImageResponse: ImageResponseLike;
  loadFonts: () => Promise<ImageResponseFont[]>;
  findCharacter(version: VersionKey, name: string): Promise<CharacterRecord | null>;
  resolveOrigin(request: Request): string;
  /** Records a request answered 400, for its operators to count. */
  reportRejection(reason: ShareOgRejection): void;
  siteName: string;
  siteAvatarUrl: string;
  /** Records why an image was not made and returns the ID its 500 carries. */
  reportFailure(error: unknown): string;
  responseHeaders: Readonly<{
    success: Readonly<Record<string, string>>;
    error: Readonly<Record<string, string>>;
  }>;
};

type OgMessageKey = keyof typeof ogMessages.en;
type OgTranslate = (key: OgMessageKey, parameters?: MessageParameters) => string;

/**
 * The image language: the URL's explicit language, then the sharer's stored
 * language, then English. Never the crawler's request headers, so one image
 * URL always renders, and caches, the same image.
 */
function ogLocale(query: URLSearchParams, stored: SharePayload | null): Locale {
  return parseLocale(query.get(SHARE_OG_LOCALE_PARAM)) ?? stored?.locale ?? DEFAULT_LOCALE;
}

const DISCORD = {
  appBg: '#313338',
  panelBg: '#2b2d31',
  panelRaised: '#232428',
  panelDeep: '#1e1f22',
  text: '#f2f3f5',
  textNormal: '#dbdee1',
  textMuted: '#b5bac1',
  textSubtle: '#949ba4',
  link: 'hsl(207, 96%, 69%)',
  blurple: '#5865f2',
  border: 'rgba(78, 80, 88, 0.72)',
};

const { width: OG_WIDTH, height: OG_HEIGHT } = SHARE_OG_IMAGE_SIZE;
export const OG_FONT_NAME = 'Noto Sans SC';
const OG_FONT_FAMILY = `"${OG_FONT_NAME}", Arial, sans-serif`;
const OG_ACCENT_WIDTH = 10;
/** The portrait beside a shared fragment fills the image's height at the portrait's own ratio. */
const FRAGMENT_PORTRAIT_WIDTH = Math.round(OG_HEIGHT * (512 / 768));
/** Pixels between two fragment lines, which fitting, measuring and drawing must agree on. */
const FRAGMENT_LINE_GAP = Object.freeze({ context: 4, selected: 7 });
const SELECTED_FRAGMENT_PADDING_Y = 13;
const SELECTED_FRAGMENT_BORDER_WIDTH = 1;
const FRAGMENT_MESSAGE_FONT_SIZE = 22;
const FRAGMENT_MESSAGE_FONT_WEIGHT = 650;
const FRAGMENT_MESSAGE_LINE_HEIGHT = 1.34;
const FRAGMENT_MESSAGE_MAX_LINES = 3;
function getImageResponseOptions(
  fonts: ImageResponseFont[],
  headers: Readonly<Record<string, string>>,
): ImageResponseOptions {
  return {
    width: OG_WIDTH,
    height: OG_HEIGHT,
    fonts,
    headers: { ...headers },
  };
}

function getRealmColor(tier: string): string {
  switch (tier) {
    case '超脱境':
    case '半步超脱境':
    case '仙帝境':
      return '#eb459e';
    case '玄仙境':
    case '金仙境':
    case '真仙境':
      return '#fee75c';
    case '渡劫期':
    case '大乘期':
    case '合体期':
      return '#57f287';
    case '炼虚期':
    case '化神期':
    case '元婴期':
      return '#1abc9c';
    case '金丹期':
    case '筑基期':
    case '炼气期':
      return '#e67e22';
    case '凡人':
      return '#95a5a6';
    default:
      return DISCORD.blurple;
  }
}

function getGenderColor(gender: string): string {
  if (gender === '男') return '#00aff4';
  if (gender === '女') return '#eb459e';
  return DISCORD.blurple;
}

function resolveImageUrl(origin: string, imageUrl: string | undefined): string | null {
  if (!imageUrl) return null;
  try {
    return new URL(imageUrl, origin).toString();
  } catch {
    // A value that is no URL relative to the origin is passed through unchanged for the image renderer to judge.
    return imageUrl;
  }
}

function truncateText(text: string, maxLength: number): string {
  const chars = Array.from(text);
  if (chars.length <= maxLength) return text;
  return `${chars.slice(0, maxLength - 3).join('')}...`;
}

function getOgMessageLayout(message: string): OgMessageLayout {
  const fontSize = FRAGMENT_MESSAGE_FONT_SIZE;
  const lineHeight = FRAGMENT_MESSAGE_LINE_HEIGHT;
  const visualLineHeight = Math.ceil(fontSize * lineHeight);
  const maxWidthPx = getOgMessageMaxWidth();
  const visualLines = splitInlineSegments(
    [{ text: message.trim() }],
    maxWidthPx,
    FRAGMENT_MESSAGE_MAX_LINES,
    fontSize
  );
  const lineCount = visualLines.length;

  return {
    lineCount,
    maxWidthPx,
    height: 56 + (lineCount - 1) * visualLineHeight,
    contentHeight: lineCount * visualLineHeight,
    fontSize,
    fontWeight: FRAGMENT_MESSAGE_FONT_WEIGHT,
    lineHeight,
    visualLineHeight,
    visualLines,
  };
}

function getOgMessageMaxWidth(): number {
  const rightPanelWidth = OG_WIDTH - OG_ACCENT_WIDTH - FRAGMENT_PORTRAIT_WIDTH;
  const rightPanelInnerWidth = rightPanelWidth - 28 * 2;
  return rightPanelInnerWidth - 4 - 18 * 2;
}

function cleanInlineMarkdown(text: string): string {
  return replaceInlineLinks(stripBlockMarkdown(text))
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Drops images and keeps only the label of a link. */
function replaceInlineLinks(text: string): string {
  return text
    .replace(/!\[[^\]]*]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)]\([^)]+\)/g, '$1');
}

function stripBlockMarkdown(text: string): string {
  return text
    .replace(/^#{1,6}\s+/, '')
    .replace(/^>\s*/, '')
    .replace(/^(?:[-*+]|\d+[.)])\s+/, '')
    .trim();
}

function fitContextLines(lines: FragmentLine[], side: 'before' | 'after', visualLineLimit: number): FragmentLine[] {
  if (!lines.length || visualLineLimit <= 0) return [];

  const ordered = side === 'before' ? [...lines].reverse() : lines;
  const selected: FragmentLine[] = [];
  let remaining = visualLineLimit;

  for (const line of ordered) {
    const fullVisualLines = getFragmentLineLayout(line, 'context', selected.length).visualLines.length;
    const visualLines = Math.min(fullVisualLines, remaining);
    selected.push(visualLines < fullVisualLines ? { ...line, visualLineLimit: visualLines } : line);
    remaining -= visualLines;
    if (remaining <= 0) break;
  }

  return side === 'before' ? selected.reverse() : selected;
}

function parseInlineMarkdownSegments(text: string): FragmentInlineSegment[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean);
  return parts
    .map((part) => {
      const strong = part.match(/^\*\*([^*]+)\*\*$/);
      if (strong) {
        return { text: strong[1], strong: true };
      }

      const code = part.match(/^`([^`]+)`$/);
      if (code) {
        return { text: code[1], code: true };
      }

      return {
        text: replaceInlineLinks(part).replace(/__([^_]+)__/g, '$1'),
      };
    })
    .filter((segment) => segment.text.length > 0);
}

const FORBIDDEN_LINE_START_CHARS = new Set(Array.from('，。、；：？！,.!?;:)]}）】》」』”’…'));

function hasSameInlineStyle(a: FragmentInlineSegment, b: FragmentInlineSegment): boolean {
  return Boolean(a.strong) === Boolean(b.strong) && Boolean(a.code) === Boolean(b.code);
}

function appendInlineSegment(line: FragmentInlineSegment[], segment: FragmentInlineSegment) {
  if (!segment.text) return;

  const previous = line[line.length - 1];
  if (previous && hasSameInlineStyle(previous, segment)) {
    previous.text += segment.text;
    return;
  }

  line.push({ ...segment });
}

function splitInlineSegments(
  segments: FragmentInlineSegment[],
  maxWidthPx: number,
  maxLines: number,
  fontSize: number,
  continuationIndentPx = 0
): FragmentVisualLine[] {
  const chars = segments.flatMap((segment) =>
    Array.from(segment.text).map((char) => ({ ...segment, text: char }))
  );
  const allLines: FragmentVisualLine[] = [];
  let currentLine: FragmentInlineSegment[] = [];
  let currentWidth = 0;

  const pushLine = () => {
    if (currentLine.length) {
      const indentPx = allLines.length === 0 ? 0 : continuationIndentPx;
      allLines.push({
        segments: currentLine,
        indentPx,
        widthPx: Math.max(fontSize * 8, maxWidthPx - indentPx),
        contentWidthPx: currentWidth,
      });
    }
    currentLine = [];
    currentWidth = 0;
  };

  for (let index = 0; index < chars.length; index += 1) {
    const segment = chars[index];
    const lineLimit = Math.max(fontSize * 8, maxWidthPx - (allLines.length === 0 ? 0 : continuationIndentPx));
    const charWidth = estimateInlineSegmentWidth(segment, fontSize);

    if (currentLine.length && currentWidth + charWidth > lineLimit) {
      pushLine();
    }

    if (!currentLine.length && allLines.length && FORBIDDEN_LINE_START_CHARS.has(segment.text)) {
      const previousLine = allLines[allLines.length - 1];
      appendInlineSegment(previousLine.segments, segment);
      previousLine.contentWidthPx += charWidth;
      continue;
    }

    appendInlineSegment(currentLine, segment);
    currentWidth += charWidth;
  }

  pushLine();
  const lines = allLines.length ? allLines : [{ segments: [{ text: '' }], indentPx: 0, widthPx: maxWidthPx, contentWidthPx: 0 }];
  if (lines.length <= maxLines) return lines;

  const limited = lines.slice(0, maxLines);
  const lastLine = limited[limited.length - 1];
  limited[limited.length - 1] = fitVisualLineWithEllipsis(lastLine, fontSize);
  return limited;
}

function fitVisualLineWithEllipsis(line: FragmentVisualLine, fontSize: number): FragmentVisualLine {
  const ellipsis: FragmentInlineSegment = { text: '...' };
  const ellipsisWidth = estimateInlineSegmentsWidth([ellipsis], fontSize);
  const chars = line.segments.flatMap((segment) =>
    Array.from(segment.text).map((char) => ({
      text: char,
      strong: segment.strong,
      code: segment.code,
    }))
  );

  while (chars.length && /[.。…\s]/u.test(chars[chars.length - 1].text)) {
    chars.pop();
  }

  // `estimateInlineSegmentsWidth` of each prefix, summed in its order: one
  // pass instead of re-summing the line after every removed character.
  const prefixWidths = [0];
  for (const char of chars) {
    prefixWidths.push(prefixWidths[prefixWidths.length - 1] + estimateInlineSegmentWidth(char, fontSize));
  }
  let length = chars.length;
  while (length && prefixWidths[length] + ellipsisWidth > line.widthPx) {
    length -= 1;
  }
  chars.length = length;

  const segments: FragmentInlineSegment[] = [];
  for (const char of chars) {
    appendInlineSegment(segments, char);
  }

  appendInlineSegment(segments, ellipsis);

  return {
    ...line,
    segments,
    contentWidthPx: estimateInlineSegmentsWidth(segments, fontSize),
  };
}

const NARROW_INLINE_CHAR = /^[\w\s'"`|/\\-]$/u;
const HALF_WIDTH_PUNCTUATION = /^[,.;:!?()[\]{}<>]$/u;
const NARROW_CHAR_CLASS = 1;
const HALF_WIDTH_CHAR_CLASS = 2;
const FULL_WIDTH_CHAR_CLASS = 3;
/** Each UTF-16 code unit's width class once classified; 0 until then. */
const charClassesByCodeUnit = new Uint8Array(0x10000);

function classifyInlineChar(char: string): number {
  return NARROW_INLINE_CHAR.test(char)
    ? NARROW_CHAR_CLASS
    : HALF_WIDTH_PUNCTUATION.test(char)
      ? HALF_WIDTH_CHAR_CLASS
      : FULL_WIDTH_CHAR_CLASS;
}

/** The width class of a character, classified once per code unit rather than per occurrence. */
function inlineCharClass(char: string): number {
  if (char.length !== 1) return classifyInlineChar(char);
  const code = char.charCodeAt(0);
  let charClass = charClassesByCodeUnit[code];
  if (charClass === 0) {
    charClass = classifyInlineChar(char);
    charClassesByCodeUnit[code] = charClass;
  }
  return charClass;
}

function estimateInlineSegmentWidth(segment: FragmentInlineSegment, fontSize: number): number {
  const charClass = inlineCharClass(segment.text);
  const baseWidth = charClass === NARROW_CHAR_CLASS
    ? fontSize * 0.56
    : charClass === HALF_WIDTH_CHAR_CLASS
      ? fontSize * 0.38
      : fontSize;
  return baseWidth * (segment.strong ? 1.04 : 1);
}

function estimateInlineSegmentsWidth(segments: FragmentInlineSegment[], fontSize: number): number {
  return segments.reduce(
    (sum, segment) =>
      sum + Array.from(segment.text).reduce(
        (segmentSum, char) =>
          segmentSum + estimateInlineSegmentWidth({ ...segment, text: char }, fontSize),
        0
      ),
    0
  );
}

function estimateInlineTextWidth(text: string, fontSize: number): number {
  return Array.from(text).reduce((sum, char) => sum + estimateInlineSegmentWidth({ text: char }, fontSize), 0);
}

function getContinuationIndentPx(line: FragmentLine, fontSize: number): number {
  if (line.kind === 'heading') return 0;
  const match = cleanInlineMarkdown(line.text).match(/^([^\s：:，。、；？！,.!?;]{1,6}[：:])\s*/u);
  return match ? estimateInlineTextWidth(match[1], fontSize) : 0;
}

function getFragmentTextMaxWidth(line: FragmentLine, tone: 'context' | 'selected'): number {
  if (tone === 'context') {
    if (line.kind === 'quote') return 628;
    if (line.kind === 'list') return 632;
    return 656;
  }

  if (line.kind === 'quote') return 612;
  if (line.kind === 'list') return 604;
  if (line.kind === 'heading') return 632;
  return 640;
}

function fitSelectedLines(lines: FragmentLine[], contentBudgetHeight: number): FragmentLine[] {
  if (!lines.length || contentBudgetHeight <= 0) return [];

  const selected: FragmentLine[] = [];
  const gap = FRAGMENT_LINE_GAP.selected;
  let remainingHeight = contentBudgetHeight;

  for (const line of lines) {
    const gapBefore = selected.length ? gap : 0;
    if (remainingHeight <= gapBefore) break;

    remainingHeight -= gapBefore;
    const layout = getFragmentLineLayout(line, 'selected', selected.length);
    if (layout.height <= remainingHeight) {
      selected.push(line);
      remainingHeight -= layout.height;
      continue;
    }

    const visualLineLimit = Math.floor(remainingHeight / layout.visualLineHeight);
    if (visualLineLimit > 0) {
      selected.push({ ...line, visualLineLimit });
    }
    break;
  }

  return selected;
}

function getSelectedFragmentLayout(lines: FragmentLine[], outerBudgetHeight: number): SelectedFragmentLayout {
  const contentBudgetHeight = Math.max(
    0,
    outerBudgetHeight - SELECTED_FRAGMENT_PADDING_Y * 2 - SELECTED_FRAGMENT_BORDER_WIDTH * 2
  );
  const displayLines = fitSelectedLines(lines, contentBudgetHeight);
  const contentHeight = getFragmentStackHeight(displayLines, 'selected');
  const height = Math.min(
    outerBudgetHeight,
    contentHeight + SELECTED_FRAGMENT_PADDING_Y * 2 + SELECTED_FRAGMENT_BORDER_WIDTH * 2
  );

  return { lines: displayLines, height, contentHeight, contentBudgetHeight };
}

function getFragmentLines(
  fragment: string | undefined,
  placeholder: string,
  sourceText?: string,
  selectedLimitOverride?: number,
): FragmentLine[] {
  // A share's fragment is stored with trimmed lines and LF breaks.
  const selectedRawLines = normalizeTypography(fragment || placeholder)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const context = fragment ? findFragmentContext(sourceText, fragment) : undefined;
  const selectedLimit = selectedLimitOverride ?? (context ? 5 : 7);
  const parsed: FragmentLine[] = [];

  parsed.push(...(context?.before ?? []).map((line) => parseFragmentLine(line, 'before')));

  parsed.push(...selectedRawLines.slice(0, selectedLimit).map((line) => parseFragmentLine(line, 'selected')));

  if (selectedRawLines.length > selectedLimit) {
    parsed.push({ kind: 'text', text: '...', role: 'selected' });
  }

  parsed.push(...(context?.after ?? []).map((line) => parseFragmentLine(line, 'after')));

  return parsed;
}

function parseFragmentLine(line: string, role: FragmentLine['role']): FragmentLine {
  const headingLimit = 240;
  const quoteLimit = 280;
  const listLimit = 280;
  const textLimit = 320;
  const heading = line.match(/^#{1,6}\s+(.+)$/);
  if (heading) {
    return { kind: 'heading', text: truncateText(stripBlockMarkdown(heading[1]), headingLimit), role };
  }

  const quote = line.match(/^>\s*(.+)$/);
  if (quote) {
    return { kind: 'quote', text: truncateText(stripBlockMarkdown(quote[1]), quoteLimit), role };
  }

  const list = line.match(/^(?:[-*+]|\d+[.)])\s+(.+)$/);
  if (list) {
    return { kind: 'list', text: truncateText(stripBlockMarkdown(list[1]), listLimit), role };
  }

  return { kind: 'text', text: truncateText(stripBlockMarkdown(line), textLimit), role };
}

function findFragmentContext(sourceText: string | undefined, fragment: string): FragmentContext | undefined {
  if (!sourceText) return undefined;

  const sourceLines = sourceText
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((raw) => ({ raw: raw.trim(), comparable: comparableFragmentLine(raw) }))
    .filter((line) => line.raw && line.comparable);
  const fragmentLines = fragment
    .split('\n')
    .map(comparableFragmentLine)
    .filter(Boolean);

  if (!sourceLines.length || !fragmentLines.length) return undefined;

  let bestMatch: { sourceStart: number; sourceEnd: number; count: number } | undefined;
  for (let sourceStart = 0; sourceStart < sourceLines.length; sourceStart += 1) {
    for (let fragmentStart = 0; fragmentStart < fragmentLines.length; fragmentStart += 1) {
      let sourceIndex = sourceStart;
      let fragmentIndex = fragmentStart;
      while (
        sourceIndex < sourceLines.length &&
        fragmentIndex < fragmentLines.length &&
        linesReferToSameFragment(fragmentLines[fragmentIndex], sourceLines[sourceIndex].comparable)
      ) {
        sourceIndex += 1;
        fragmentIndex += 1;
      }

      const count = sourceIndex - sourceStart;
      if (count > (bestMatch?.count ?? 0)) {
        bestMatch = { sourceStart, sourceEnd: sourceIndex - 1, count };
      }
    }
  }

  if (!bestMatch?.count) return undefined;
  return {
    before: sourceLines
      .slice(Math.max(0, bestMatch.sourceStart - 3), bestMatch.sourceStart)
      .map((line) => line.raw),
    after: sourceLines
      .slice(bestMatch.sourceEnd + 1, bestMatch.sourceEnd + 4)
      .map((line) => line.raw),
  };
}

function comparableFragmentLine(line: string): string {
  return cleanInlineMarkdown(line).replace(/\s+/g, '').trim();
}

function linesReferToSameFragment(fragmentLine: string, sourceLine: string): boolean {
  if (!fragmentLine || !sourceLine) return false;
  if (fragmentLine === sourceLine) return true;

  const shorter = fragmentLine.length < sourceLine.length ? fragmentLine : sourceLine;
  const longer = fragmentLine.length < sourceLine.length ? sourceLine : fragmentLine;
  return shorter.length >= 4 && longer.includes(shorter);
}

const OG_REJECTIONS = {
  missing_version: 'Version is required',
  invalid_version: 'Invalid version',
  missing_name: 'Name is required',
} as const;

/** What a direct image request lacks, never what it asked for. */
export type ShareOgRejection = keyof typeof OG_REJECTIONS;

/** A direct image's payload, null for a blank name, or what its request lacks. */
function directOgPayload(query: URLSearchParams): ShareLandingPayload | ShareOgRejection | null {
  const version = query.get('version');
  if (!version) return 'missing_version';
  if (!normalizeVersionKey(version)) return 'invalid_version';
  if (!query.get('name')) return 'missing_name';
  return normalizeShareLandingPayload(shareQueryPayload(query));
}

export function createShareOgHandler(options: ShareOgHandlerOptions) {
  const {
    ImageResponse,
    findCharacter,
    reportFailure,
    responseHeaders,
    siteAvatarUrl,
    siteName,
  } = options;
  const ogErrorResponse = (body: string, status: 400 | 404 | 500, failureId?: string): Response => new Response(body, {
    status,
    headers: { ...responseHeaders.error, ...(failureId === undefined ? {} : { [FAILURE_ID_HEADER]: failureId }) },
  });
  // Each read names itself in the failure it raises.
  const readShare = Effect.fn('sharing.og.read-share')((id: string) => portStep(() => options.store.get(id)));
  const loadFonts = Effect.fn('sharing.og.load-fonts')(() => portStep(() => options.loadFonts()));
  const readCharacter = Effect.fn('sharing.og.read-character')((version: VersionKey, name: string) => (
    portStep(() => findCharacter(version, name))
  ));

  const respond = Effect.fn('sharing.og.respond')(function* (request: Request) {
    const origin = options.resolveOrigin(request);
    const resolvedSiteAvatarUrl = resolveImageUrl(origin, siteAvatarUrl) ?? siteAvatarUrl;
    const query = new URL(request.url).searchParams;
    const shareId = normalizeShareId(query.get('share'));
    const storedPayload = shareId ? yield* readShare(shareId) : null;
    const locale = ogLocale(query, storedPayload);
    const t: OgTranslate = (key, parameters) => translate(ogMessages, locale, key, parameters);

    if (query.get('expired') === '1' || (shareId && !storedPayload)) {
      const fonts = yield* loadFonts();
      return new ImageResponse(
        renderExpiredShareOg({ siteAvatarUrl: resolvedSiteAvatarUrl, siteName, t }),
        getImageResponseOptions(fonts, responseHeaders.success),
      );
    }

    const direct = storedPayload ? null : directOgPayload(query);
    if (typeof direct === 'string') {
      options.reportRejection(direct);
      return ogErrorResponse(OG_REJECTIONS[direct], 400);
    }
    const subject = storedPayload
      ? yield* storedShare(storedPayload, findCharacter)
      : direct && { payload: direct, character: yield* readCharacter(direct.version, direct.name) };
    if (!subject?.character) return ogErrorResponse('Character not found', 404);
    const { character, payload: { message, fragment, portrait, rev } } = subject;

    const imageUrl = characterPrimaryPortraitFor(character, portrait)?.og.url ?? '';
    const fullImageUrl = resolveImageUrl(origin, imageUrl);
    const customMessage = message ?? t('defaultShareMessage');
    const fonts = yield* loadFonts();

    return new ImageResponse(
      rev === 2
        ? renderDiscordFragmentOg({ character, fullImageUrl, message: customMessage, fragment, siteAvatarUrl: resolvedSiteAvatarUrl, siteName, t })
        : renderDiscordDefaultOg({ character, fullImageUrl, message: customMessage, siteAvatarUrl: resolvedSiteAvatarUrl, siteName, t }),
      getImageResponseOptions(fonts, responseHeaders.success)
    );
  });

  return {
    // The inner run keeps the failed step's name with its error for the reporter.
    GET: (request: Request): Promise<Response> => runPromise(portStep(() => runPromise(respond(request))).pipe(
      Effect.catch((error) => Effect.sync(() => (
        ogErrorResponse('Failed to generate image', 500, reportFailure(error))
      ))),
    )),
  };
}

function renderExpiredShareOg({ siteAvatarUrl, siteName, t }: { siteAvatarUrl: string; siteName: string; t: OgTranslate }) {
  return (
    <div
      style={{
        display: 'flex',
        width: '100%',
        height: '100%',
        padding: '0',
        backgroundColor: DISCORD.panelBg,
        color: DISCORD.textNormal,
        fontFamily: OG_FONT_FAMILY,
      }}
    >
      <div
        style={{
          display: 'flex',
          width: '100%',
          height: '100%',
          overflow: 'hidden',
          border: `1px solid ${DISCORD.border}`,
          borderLeft: 'none',
          backgroundColor: DISCORD.panelBg,
        }}
      >
        <div
          style={{
            display: 'flex',
            width: `${OG_ACCENT_WIDTH}px`,
            height: '100%',
            backgroundColor: DISCORD.blurple,
          }}
        />
        <div
          style={{
            display: 'flex',
            flex: 1,
            padding: '48px 56px',
            flexDirection: 'column',
            justifyContent: 'center',
            gap: '28px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div
              style={{
                display: 'flex',
                width: '56px',
                height: '56px',
                borderRadius: '28px',
                alignItems: 'center',
                justifyContent: 'center',
                border: `2px solid ${DISCORD.blurple}`,
                overflow: 'hidden',
              }}
            >
              <img
                src={siteAvatarUrl}
                alt={siteName}
                width={56}
                height={56}
                style={{
                  width: '100%',
                  height: '100%',
                  borderRadius: '28px',
                }}
              />
            </div>
            <div style={{ display: 'flex', color: DISCORD.textMuted, fontSize: '22px', fontWeight: 800 }}>
              {t('sharedFrom', { siteName })}
            </div>
          </div>
          <div
            style={{
              display: 'flex',
              color: DISCORD.link,
              fontSize: '78px',
              fontWeight: 900,
              lineHeight: 1,
            }}
          >
            {t('shareExpired')}</div>
          <div
            style={{
              display: 'flex',
              maxWidth: '820px',
              color: DISCORD.textNormal,
              fontSize: '34px',
              fontWeight: 700,
              lineHeight: 1.35,
            }}
          >
            {t('expiredContinue', { siteName })}</div>
        </div>
      </div>
    </div>
  );
}

function renderDiscordDefaultOg({
  character,
  fullImageUrl,
  message,
  siteAvatarUrl,
  siteName,
  t,
}: {
  character: CharacterRecord;
  fullImageUrl: string | null;
  message: string;
  siteAvatarUrl: string;
  siteName: string;
  t: OgTranslate;
}) {
  const aliasesStr = character.aliases.join('、') || t('noAliases');
  const affiliationStr = character.affiliation || t('unknownAffiliation');
  const realmStr = displayRealmLabel(character.realm, character.realmTier);
  const embedBorderColor = getGenderColor(character.gender);
  const realmColor = getRealmColor(character.realmTier);
  const headerTags: OgTag[] = [
    { value: realmStr, color: realmColor, limit: 8 },
    { value: affiliationStr, color: DISCORD.textNormal, limit: 10 },
    { value: character.world, color: DISCORD.textNormal, limit: 8 },
  ];

  return (
    <div
      style={{
        display: 'flex',
        width: '100%',
        height: '100%',
        padding: '0',
        backgroundColor: DISCORD.panelBg,
        color: DISCORD.textNormal,
        fontFamily: OG_FONT_FAMILY,
      }}
    >
      <div
        style={{
          display: 'flex',
          width: '100%',
          height: '100%',
          overflow: 'hidden',
          borderRadius: '0',
          border: `1px solid ${DISCORD.border}`,
          borderLeft: 'none',
          backgroundColor: DISCORD.panelBg,
        }}
      >
        {/* Left colored bar */}
        <div
          style={{
            display: 'flex',
            width: `${OG_ACCENT_WIDTH}px`,
            height: '100%',
            backgroundColor: embedBorderColor,
          }}
        />
        <div
          style={{
            display: 'flex',
            flex: 1,
            minWidth: 0,
            padding: '38px 40px 32px',
            flexDirection: 'column',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                display: 'flex',
                width: '48px',
                height: '48px',
                borderRadius: '24px',
                alignItems: 'center',
                justifyContent: 'center',
                border: `2px solid ${embedBorderColor}`,
                overflow: 'hidden',
              }}
            >
              <img
                src={siteAvatarUrl}
                alt={siteName}
                width={48}
                height={48}
                style={{
                  width: '100%',
                  height: '100%',
                  borderRadius: '24px',
                }}
              />
            </div>
            <div style={{ display: 'flex', color: DISCORD.textMuted, fontSize: '18px', fontWeight: 800, textShadow: '0 1px 2px rgba(0, 0, 0, 0.4)' }}>
              {t('sharedFrom', { siteName })}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginTop: '16px' }}>
            <div
              style={{
                display: 'flex',
                color: DISCORD.link,
                fontSize: '64px',
                fontWeight: 900,
                lineHeight: 1,
                textShadow: '0 2px 4px rgba(0, 0, 0, 0.35)',
              }}
            >
              {character.name}
            </div>
            <div style={{ display: 'flex', flex: 1, gap: '8px', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center' }}>
              <div
                style={{
                  display: 'flex',
                  width: '42px',
                  height: '42px',
                  borderRadius: '21px',
                  backgroundColor: DISCORD.panelBg,
                  border: '4px solid #1e1f22',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 2px 5px rgba(0, 0, 0, 0.2)',
                }}
              >
                <GenderGlyph gender={character.gender} size={24} />
              </div>
              {headerTags.map((tag) => (
                <div
                  key={`${tag.value}-${tag.color}`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '8px 12px',
                    borderRadius: '4px',
                    backgroundColor: DISCORD.panelDeep,
                    border: `1px solid ${DISCORD.border}`,
                    boxShadow: '0 2px 5px rgba(0, 0, 0, 0.2)',
                  }}
                >
                  <span
                    style={{
                      display: 'flex',
                      width: '10px',
                      height: '10px',
                      borderRadius: '5px',
                      backgroundColor: tag.color,
                      boxShadow: '0 1px 2px rgba(0, 0, 0, 0.35)',
                    }}
                  />
                  <span style={{ display: 'flex', color: DISCORD.text, fontSize: '19px', fontWeight: 900, textShadow: '0 1px 2px rgba(0, 0, 0, 0.2)' }}>
                    {truncateText(tag.value, tag.limit)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              marginTop: '18px',
              padding: '14px 17px',
              borderRadius: '5px',
              backgroundColor: DISCORD.panelRaised,
              border: `1px solid ${DISCORD.border}`,
              alignItems: 'center',
              gap: '12px',
              boxShadow: '0 3px 6px rgba(0, 0, 0, 0.2)',
            }}
          >
            <span style={{ display: 'flex', color: DISCORD.textSubtle, fontSize: '17px', fontWeight: 800, textShadow: '0 1px 2px rgba(0, 0, 0, 0.2)' }}>
              {t('aliases')}</span>
            <span style={{ display: 'flex', color: DISCORD.textNormal, fontSize: '24px', fontWeight: 800, lineHeight: 1.22, textShadow: '0 1px 2px rgba(0, 0, 0, 0.2)' }}>
              {truncateText(aliasesStr, 44)}
            </span>
          </div>

          <div
            style={{
              display: 'flex',
              flex: 1,
              width: '100%',
              marginTop: '24px',
              marginBottom: '18px',
              padding: '26px 28px',
              borderRadius: '6px',
              borderLeft: `5px solid ${DISCORD.blurple}`,
              backgroundColor: DISCORD.panelDeep,
              color: DISCORD.text,
              fontSize: '27px',
              lineHeight: 1.36,
              flexDirection: 'column',
              justifyContent: 'flex-start',
              boxShadow: '0 4px 10px rgba(0, 0, 0, 0.2)',
              overflow: 'hidden',
            }}
          >
            <span style={{ display: 'flex', textShadow: '0 1px 2px rgba(0, 0, 0, 0.2)' }}>
              {truncateText(message, 112)}
            </span>
          </div>

          <div
            style={{
              display: 'flex',
              color: DISCORD.textSubtle,
              fontSize: '17px',
              alignItems: 'center',
              gap: '9px',
              textShadow: '0 1px 2px rgba(0, 0, 0, 0.3)',
            }}
          >
            <span
              style={{
                display: 'flex',
                width: '18px',
                height: '18px',
                borderRadius: '9px',
                backgroundColor: DISCORD.blurple,
                boxShadow: '0 1px 2px rgba(0, 0, 0, 0.35)',
              }}
            />
            {t('characterFooter')}</div>
        </div>

        <div
          style={{
            display: 'flex',
            width: '356px',
            height: '100%',
            position: 'relative',
            backgroundColor: DISCORD.panelDeep,
            borderLeft: `1px solid ${DISCORD.border}`,
            overflow: 'hidden',
          }}
        >
          {fullImageUrl ? (
            <img
              src={fullImageUrl}
              alt={character.name}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
              }}
            />
          ) : (
            <div
              style={{
                display: 'flex',
                width: '100%',
                height: '100%',
                alignItems: 'center',
                justifyContent: 'center',
                color: DISCORD.textSubtle,
                fontSize: '76px',
                fontWeight: 900,
              }}
            >
              {character.name.slice(0, 2)}
            </div>
          )}
          <div
            style={{
              display: 'flex',
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: '128px',
              background: 'linear-gradient(180deg, rgba(30, 31, 34, 0), rgba(30, 31, 34, 0.92))',
            }}
          />
          <div
            style={{
              display: 'flex',
              position: 'absolute',
              right: '22px',
              bottom: '22px',
              width: '46px',
              height: '46px',
              borderRadius: '23px',
              backgroundColor: DISCORD.panelBg,
              border: '4px solid #1e1f22',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 4px 12px rgba(0, 0, 0, 0.4)',
            }}
          >
            <GenderGlyph gender={character.gender} size={26} />
          </div>
        </div>
      </div>
    </div>
  );
}

function renderDiscordFragmentOg({
  character,
  fullImageUrl,
  message,
  fragment,
  siteAvatarUrl,
  siteName,
  t,
}: {
  character: CharacterRecord;
  fullImageUrl: string | null;
  message: string;
  fragment: string | undefined;
  siteAvatarUrl: string;
  siteName: string;
  t: OgTranslate;
}) {
  const affiliationStr = character.affiliation || t('unknownAffiliation');
  const realmStr = displayRealmLabel(character.realm, character.realmTier);
  const realmColor = getRealmColor(character.realmTier);
  const embedBorderColor = getGenderColor(character.gender);
  const messageLayout = getOgMessageLayout(message);
  const portraitWidth = FRAGMENT_PORTRAIT_WIDTH;
  const selectedLimit = messageLayout.lineCount >= 3 ? 3 : 4;
  const contextVisualLineLimit = 3;
  const contextVisualLineHeight = 28;
  const fragmentHeight = 418 - (messageLayout.lineCount - 1) * 30;
  const lines = getFragmentLines(fragment, t('noLoreExcerpt'), character.rawText, selectedLimit);
  const beforeLines = lines.filter((line) => line.role === 'before');
  const selectedLines = lines.filter((line) => line.role === 'selected');
  const afterLines = lines.filter((line) => line.role === 'after');
  const displayBeforeLines = fitContextLines(beforeLines, 'before', contextVisualLineLimit);
  const displayAfterLines = fitContextLines(afterLines, 'after', contextVisualLineLimit);
  const beforeHeight = getFragmentStackHeight(displayBeforeLines, 'context', contextVisualLineLimit, contextVisualLineHeight);
  const afterHeight = getFragmentStackHeight(displayAfterLines, 'context', contextVisualLineLimit, contextVisualLineHeight);
  const fragmentStackGap = 8;
  const selectedBudgetHeight = Math.max(0, fragmentHeight - beforeHeight - afterHeight - fragmentStackGap * 2);
  const selectedLayout = getSelectedFragmentLayout(selectedLines, selectedBudgetHeight);
  const tags: OgTag[] = [
    { value: realmStr, color: realmColor, limit: 8 },
    { value: affiliationStr, color: DISCORD.textNormal, limit: 10 },
  ];

  return (
    <div
      style={{
        display: 'flex',
        width: '100%',
        height: '100%',
        padding: '0',
        backgroundColor: DISCORD.panelBg,
        color: DISCORD.textNormal,
        fontFamily: OG_FONT_FAMILY,
      }}
    >
      <div
        style={{
          display: 'flex',
          width: '100%',
          height: '100%',
          overflow: 'hidden',
          borderRadius: '0',
          border: `1px solid ${DISCORD.border}`,
          borderLeft: 'none',
          backgroundColor: DISCORD.panelBg,
        }}
      >
        <div
          style={{
            display: 'flex',
            width: `${OG_ACCENT_WIDTH}px`,
            height: '100%',
            backgroundColor: embedBorderColor,
            flexShrink: 0,
          }}
        />
        <div
          style={{
            display: 'flex',
            width: `${portraitWidth}px`,
            height: '100%',
            position: 'relative',
            backgroundColor: DISCORD.panelDeep,
            borderRight: `1px solid ${DISCORD.border}`,
            overflow: 'hidden',
          }}
        >
          {fullImageUrl ? (
            <img
              src={fullImageUrl}
              alt={character.name}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'fill',
              }}
            />
          ) : (
            <div
              style={{
                display: 'flex',
                width: '100%',
                height: '100%',
                alignItems: 'center',
                justifyContent: 'center',
                color: DISCORD.textSubtle,
                fontSize: '72px',
                fontWeight: 900,
              }}
            >
              {character.name.slice(0, 2)}
            </div>
          )}
          <div
            style={{
              display: 'flex',
              position: 'absolute',
              inset: 0,
              background: 'linear-gradient(180deg, rgba(30, 31, 34, 0) 42%, rgba(30, 31, 34, 0.9) 100%)',
            }}
          />
          <div
            style={{
              display: 'flex',
              position: 'absolute',
              left: '18px',
              right: '18px',
              bottom: '18px',
              alignItems: 'center',
              gap: '11px',
            }}
          >
            <div
              style={{
                display: 'flex',
                width: '42px',
                height: '42px',
                borderRadius: '21px',
                backgroundColor: DISCORD.panelBg,
                border: '4px solid #1e1f22',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <GenderGlyph gender={character.gender} size={24} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, gap: '8px' }}>
              <span
                style={{
                  display: 'flex',
                  color: DISCORD.text,
                  fontSize: '44px',
                  fontWeight: 900,
                  lineHeight: 1,
                  fontFamily: OG_FONT_FAMILY,
                  textShadow: '0 3px 8px rgba(0, 0, 0, 0.85)',
                }}
              >
                {character.name}
              </span>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {tags.map((tag) => (
                  <div
                    key={`${tag.value}-${tag.color}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '6px 12px',
                      borderRadius: '4px',
                      backgroundColor: 'rgba(35, 36, 40, 0.92)',
                      border: `1px solid ${DISCORD.border}`,
                      boxShadow: '0 2px 6px rgba(0, 0, 0, 0.4)',
                    }}
                  >
                    <span
                      style={{
                        display: 'flex',
                        width: '10px',
                        height: '10px',
                        borderRadius: '5px',
                        backgroundColor: tag.color,
                        boxShadow: '0 1px 3px rgba(0, 0, 0, 0.4)',
                      }}
                    />
                    <span style={{ display: 'flex', color: DISCORD.text, fontSize: '19px', fontWeight: 900, textShadow: '0 1px 3px rgba(0, 0, 0, 0.4)' }}>
                      {truncateText(tag.value, tag.limit)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            flex: 1,
            minWidth: 0,
            padding: '26px 28px 24px',
            flexDirection: 'column',
            gap: '14px',
          }}
        >
          <div
            style={{
              display: 'flex',
              width: '100%',
              alignItems: 'center',
              justifyContent: 'flex-end',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', color: DISCORD.textMuted, fontSize: '18px', fontWeight: 800 }}>
              {t('sharedFrom', { siteName })}
            </div>
            <div
              style={{
                display: 'flex',
                width: '48px',
                height: '48px',
                borderRadius: '24px',
                alignItems: 'center',
                justifyContent: 'center',
                border: `2px solid ${embedBorderColor}`,
                overflow: 'hidden',
              }}
            >
              <img
                src={siteAvatarUrl}
                alt={siteName}
                width={48}
                height={48}
                style={{
                  width: '100%',
                  height: '100%',
                  borderRadius: '16px',
                }}
              />
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              height: `${fragmentHeight}px`,
              padding: '0 18px',
              justifyContent: 'center',
              gap: `${fragmentStackGap}px`,
              borderRadius: '6px',
              border: `1px solid ${DISCORD.border}`,
              backgroundColor: DISCORD.panelDeep,
              boxShadow: 'inset 4px 0 0 rgba(148, 155, 164, 0.5)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                display: 'flex',
                height: `${beforeHeight}px`,
                overflow: 'hidden',
              }}
            >
              <FragmentMarkdownBlocks lines={displayBeforeLines} tone="context" align="end" maxLinesPerBlock={contextVisualLineLimit} />
            </div>

            <div
              style={{
                display: 'flex',
                width: '100%',
                height: `${selectedLayout.height}px`,
                padding: `${SELECTED_FRAGMENT_PADDING_Y}px 14px`,
                borderRadius: '5px',
                border: '1px solid rgba(88, 101, 242, 0.28)',
                borderLeft: `4px solid ${DISCORD.blurple}`,
                backgroundColor: 'rgba(88, 101, 242, 0.08)',
                overflow: 'hidden',
              }}
            >
              <FragmentMarkdownBlocks lines={selectedLayout.lines} tone="selected" />
            </div>

            <div
              style={{
                display: 'flex',
                height: `${afterHeight}px`,
                overflow: 'hidden',
              }}
            >
              <FragmentMarkdownBlocks lines={displayAfterLines} tone="context" align="start" maxLinesPerBlock={contextVisualLineLimit} />
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              height: `${messageLayout.height}px`,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <div
              style={{
                display: 'flex',
                width: '100%',
                height: `${messageLayout.height}px`,
                padding: '12px 18px',
                borderRadius: '5px',
                borderLeft: `4px solid ${DISCORD.blurple}`,
                backgroundColor: DISCORD.panelDeep,
                color: DISCORD.text,
                fontSize: `${messageLayout.fontSize}px`,
                lineHeight: messageLayout.lineHeight,
                flexDirection: 'column',
                justifyContent: 'center',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  width: '100%',
                  height: `${messageLayout.contentHeight}px`,
                  overflow: 'hidden',
                }}
              >
                <FragmentVisualText
                  visualLines={messageLayout.visualLines}
                  tone="selected"
                  color={DISCORD.text}
                  fontSize={messageLayout.fontSize}
                  fontWeight={messageLayout.fontWeight}
                  lineHeight={messageLayout.lineHeight}
                  visualLineHeight={messageLayout.visualLineHeight}
                />
              </div>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              color: DISCORD.textSubtle,
              fontSize: '16px',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <span
              style={{
                display: 'flex',
                width: '16px',
                height: '16px',
                borderRadius: '8px',
                backgroundColor: DISCORD.blurple,
              }}
            />
            {t('excerptFooter')}</div>
        </div>
      </div>
    </div>
  );
}

function GenderGlyph({ gender, size }: { gender: string; size: number }) {
  if (gender !== '男' && gender !== '女') return null;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={getGenderColor(gender)} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      {gender === '男'
        ? [
          <path key="arrow-head" d="M16 3h5v5" />,
          <path key="arrow-shaft" d="m21 3-6.75 6.75" />,
          <circle key="ring" cx="10" cy="14" r="5" />,
        ]
        : [
          <circle key="ring" cx="12" cy="9" r="5" />,
          <path key="stem" d="M12 14v7" />,
          <path key="bar" d="M9 18h6" />,
        ]}
    </svg>
  );
}

function FragmentMarkdownBlocks({
  lines,
  tone,
  align = 'start',
  maxLinesPerBlock,
}: {
  lines: FragmentLine[];
  tone: 'context' | 'selected';
  align?: 'start' | 'end';
  maxLinesPerBlock?: number;
}) {
  if (!lines.length) return null;

  return (
    <div
      style={{
        display: 'flex',
        width: '100%',
        height: '100%',
        flexDirection: 'column',
        justifyContent: align === 'end' ? 'flex-end' : 'flex-start',
        gap: `${FRAGMENT_LINE_GAP[tone]}px`,
        overflow: 'hidden',
      }}
    >
      {lines.map((line, index) => (
        <FragmentMarkdownLine key={`${tone}-${line.kind}-${index}`} line={line} tone={tone} index={index} maxLines={maxLinesPerBlock} />
      ))}
    </div>
  );
}

function FragmentMarkdownLine({ line, tone, index, maxLines }: { line: FragmentLine; tone: 'context' | 'selected'; index: number; maxLines?: number }) {
  const isContext = tone === 'context';
  const layout = getFragmentLineLayout(line, tone, index, line.visualLineLimit ?? maxLines);
  const { fontSize, lineHeight, visualLineHeight, height, visualLines } = layout;
  const color = isContext ? DISCORD.textSubtle : line.kind === 'heading' ? DISCORD.link : DISCORD.textNormal;
  const opacity = isContext ? 0.65 : 1;
  const fontWeight = isContext ? (line.kind === 'heading' ? 600 : 500) : line.kind === 'heading' ? 900 : 650;

  if (line.kind === 'quote') {
    return (
      <div
        style={{
          display: 'flex',
          width: '100%',
          height: `${height}px`,
          minHeight: `${height}px`,
          paddingLeft: '12px',
          borderLeft: `3px solid ${isContext ? 'rgba(181, 186, 193, 0.45)' : DISCORD.textSubtle}`,
          color,
          opacity,
          fontSize: `${fontSize}px`,
          fontWeight,
          lineHeight,
          flexShrink: 0,
          overflow: 'hidden',
        }}
      >
        <FragmentVisualText
          visualLines={visualLines}
          tone={tone}
          color={color}
          fontSize={fontSize}
          fontWeight={fontWeight}
          lineHeight={lineHeight}
          visualLineHeight={visualLineHeight}
        />
      </div>
    );
  }

  if (line.kind === 'list') {
    return (
      <div
        style={{
          display: 'flex',
          width: '100%',
          height: `${height}px`,
          minHeight: `${height}px`,
          gap: '9px',
          alignItems: 'flex-start',
          color,
          opacity,
          fontSize: `${fontSize}px`,
          fontWeight,
          lineHeight,
          flexShrink: 0,
          overflow: 'hidden',
        }}
      >
        <span style={{ display: 'flex', width: '12px', flexShrink: 0, color: isContext ? DISCORD.textSubtle : DISCORD.blurple, fontSize: `${fontSize}px`, fontWeight: 900 }}>•</span>
        <div style={{ display: 'flex', flex: 1, minWidth: 0, height: `${height}px`, overflow: 'hidden' }}>
          <FragmentVisualText
            visualLines={visualLines}
            tone={tone}
            color={color}
            fontSize={fontSize}
            fontWeight={fontWeight}
            lineHeight={lineHeight}
            visualLineHeight={visualLineHeight}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        display: 'flex',
        width: '100%',
        height: `${height}px`,
        minHeight: `${height}px`,
        color,
        opacity,
        fontSize: `${fontSize}px`,
        fontWeight,
        lineHeight,
        flexShrink: 0,
        overflow: 'hidden',
      }}
    >
      <FragmentVisualText
        visualLines={visualLines}
        tone={tone}
        color={color}
        fontSize={fontSize}
        fontWeight={fontWeight}
        lineHeight={lineHeight}
        visualLineHeight={visualLineHeight}
      />
    </div>
  );
}

function FragmentVisualText({
  visualLines,
  tone,
  color,
  fontSize,
  fontWeight,
  lineHeight,
  visualLineHeight,
}: {
  visualLines: FragmentVisualLine[];
  tone: 'context' | 'selected';
  color: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  visualLineHeight: number;
}) {
  return (
    <div
      style={{
        display: 'flex',
        width: '100%',
        height: '100%',
        flexDirection: 'column',
        alignItems: 'flex-start',
        justifyContent: 'flex-start',
        overflow: 'hidden',
      }}
    >
      {visualLines.map((line, lineIndex) => (
        <div
          key={`visual-line-${lineIndex}`}
          style={{
            display: 'flex',
            width: `${line.widthPx}px`,
            height: `${visualLineHeight}px`,
            minHeight: `${visualLineHeight}px`,
            marginLeft: `${line.indentPx}px`,
            alignItems: 'flex-start',
            justifyContent: 'flex-start',
            color,
            fontSize: `${fontSize}px`,
            fontWeight,
            lineHeight,
            overflow: 'hidden',
            whiteSpace: 'nowrap',
          }}
        >
          {line.segments.map((segment, segmentIndex) => (
            <span
              key={`segment-${segmentIndex}`}
              style={{
                display: 'contents',
                color: segment.strong ? (tone === 'context' ? DISCORD.textMuted : DISCORD.text) : color,
                fontFamily: OG_FONT_FAMILY,
                fontWeight: segment.strong || segment.code ? (tone === 'context' ? 700 : 850) : fontWeight,
              }}
            >
              {segment.text}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

function getFragmentLineLayout(
  line: FragmentLine,
  tone: 'context' | 'selected',
  index: number,
  maxLines?: number
): FragmentLineLayout {
  const isContext = tone === 'context';
  const fontSize = isContext ? 20 : line.kind === 'heading' ? (index === 0 ? 30 : 27) : 25;
  const lineHeight = line.kind === 'heading' ? 1.2 : line.kind === 'quote' ? 1.38 : 1.34;
  const visualLineHeight = Math.ceil(fontSize * lineHeight);
  const blockMaxLines = maxLines ?? (isContext ? 3 : 8);
  const maxWidthPx = getFragmentTextMaxWidth(line, tone);
  const continuationIndentPx = getContinuationIndentPx(line, fontSize);
  const visualLines = splitInlineSegments(
    parseInlineMarkdownSegments(line.text),
    maxWidthPx,
    blockMaxLines,
    fontSize,
    continuationIndentPx
  );
  const height = visualLines.length * visualLineHeight;

  return { fontSize, lineHeight, visualLineHeight, height, visualLines };
}

function getFragmentStackHeight(
  lines: FragmentLine[],
  tone: 'context' | 'selected',
  maxLinesPerBlock?: number,
  minHeight = 0
): number {
  if (!lines.length) return 0;

  const gap = FRAGMENT_LINE_GAP[tone];
  const contentHeight = lines.reduce(
    (sum, line, index) => sum + getFragmentLineLayout(line, tone, index, line.visualLineLimit ?? maxLinesPerBlock).height,
    0
  );

  return Math.max(minHeight, contentHeight + gap * (lines.length - 1));
}

export const __ogLayoutForTest = {
  fitContextLines,
  getMessageLayout: getOgMessageLayout,
  getSelectedFragmentLayout,
  getFragmentLineLayout,
};
