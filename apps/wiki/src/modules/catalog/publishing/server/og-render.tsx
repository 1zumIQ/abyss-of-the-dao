/* eslint-disable @next/next/no-img-element -- ImageResponse JSX renders raw img elements, not next/image components. */
import 'server-only';

import React from 'react';
import type { CharacterRecord } from '@daoyuan/catalog/character/domain';
import { characterPrimaryPortraitFor, displayRealmLabel, normalizePortraitVariant } from '@daoyuan/catalog/character/domain';
import { normalizeVersionKey } from '@daoyuan/catalog/versioning';
import { findDatasetCharacterByName } from '@/modules/catalog/character/query';
import { WIKI_SITE_NAME } from '@/modules/catalog/publishing/metadata';
import { getQueryParam, getRequestOrigin } from '@/platform/http/server';
import {
  DEFAULT_SHARE_MESSAGE,
  DEFAULT_SHARE_REV,
  LEGACY_SHARE_VERSION_KEY,
  normalizeDirectShareText,
  normalizeShareFragment,
  normalizeShareId,
  normalizeShareMessage,
  normalizeShareRev,
  readStoredSharePayload,
  type ShareReader,
} from '@/modules/catalog/sharing/server';
import { ogFontUrl, OG_FONT_WEIGHTS } from '@/platform/fonts/config';
import { createWikiProviderCacheHeaders } from '#wiki/provider/cache-headers';
import { parseWikiProviderFontOriginConfig } from '#wiki/provider/fonts';

type ImageResponseFont = {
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
type OgHandlerOptions = {
  store?: ShareReader;
  ImageResponse: ImageResponseLike;
  loadFonts?: () => Promise<ImageResponseFont[]>;
  wikiAvatarUrl: string;
};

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

const OG_WIDTH = 1200;
const OG_HEIGHT = 630;
const OG_FONT_NAME = 'Noto Sans SC';
const OG_FONT_FAMILY = `"${OG_FONT_NAME}", Arial, sans-serif`;
const OG_ACCENT_WIDTH = 10;
const OG_BROWSER_CACHE_CONTROL = 'public, max-age=0, must-revalidate';
const OG_CDN_CACHE_CONTROL = 'public, s-maxage=3600';
const OG_SUCCESS_RESPONSE_HEADERS = Object.freeze({
  'Cache-Control': OG_BROWSER_CACHE_CONTROL,
  ...createWikiProviderCacheHeaders(OG_CDN_CACHE_CONTROL),
});
const OG_ERROR_RESPONSE_HEADERS = Object.freeze({
  'Cache-Control': 'no-store',
  ...createWikiProviderCacheHeaders('no-store'),
});
const REV2_CHARACTER_IMAGE_RATIO = 512 / 768;
const SELECTED_FRAGMENT_PADDING_Y = 13;
const SELECTED_FRAGMENT_BORDER_WIDTH = 1;
const FRAGMENT_MESSAGE_FONT_SIZE = 22;
const FRAGMENT_MESSAGE_FONT_WEIGHT = 650;
const FRAGMENT_MESSAGE_LINE_HEIGHT = 1.34;
const FRAGMENT_MESSAGE_MAX_LINES = 3;
let ogFontsPromise: Promise<ImageResponseFont[]> | null = null;

async function loadBundledOgFonts(): Promise<ImageResponseFont[]> {
  if (ogFontsPromise) {
    return ogFontsPromise;
  }

  ogFontsPromise = (async () => {
    const { origin, invalidVariables } = parseWikiProviderFontOriginConfig(process.env);
    if (!origin) {
      if (invalidVariables.length > 0) {
        throw new Error(`OG font origin is not configured (${invalidVariables.join(', ')})`);
      }
      return [];
    }

    return Promise.all(
      OG_FONT_WEIGHTS.map(async (weight) => {
        const url = ogFontUrl(origin, weight);
        const response = await fetch(url);
        if (!response.ok) {
          throw new Error(`Failed to fetch font from ${url}: ${response.statusText}`);
        }
        return {
          name: OG_FONT_NAME,
          data: await response.arrayBuffer(),
          weight,
          style: 'normal' as const,
        };
      })
    );
  })();

  return ogFontsPromise;
}

function getImageResponseOptions(fonts: ImageResponseFont[]): ImageResponseOptions {
  return {
    width: OG_WIDTH,
    height: OG_HEIGHT,
    fonts,
    headers: OG_SUCCESS_RESPONSE_HEADERS,
  };
}

function ogErrorResponse(body: string, status: 400 | 404 | 500): Response {
  return new Response(body, {
    status,
    headers: OG_ERROR_RESPONSE_HEADERS,
  });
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
  const portraitWidth = Math.round(OG_HEIGHT * REV2_CHARACTER_IMAGE_RATIO);
  const rightPanelWidth = OG_WIDTH - OG_ACCENT_WIDTH - portraitWidth;
  const rightPanelInnerWidth = rightPanelWidth - 28 * 2;
  return rightPanelInnerWidth - 4 - 18 * 2;
}

function cleanInlineMarkdown(text: string): string {
  return text
    .replace(/^#{1,6}\s+/, '')
    .replace(/^>\s*/, '')
    .replace(/^(?:[-*+]|\d+[.)])\s+/, '')
    .replace(/!\[[^\]]*]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)]\([^)]+\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeMarkdown(text: string): string {
  if (!text) return text;
  let normalized = text.replace(/[\u00A0\u3000]/g, ' ');

  const lines = normalized.split('\n');
  let minIndent = Infinity;
  for (const line of lines) {
    if (line.trim().length === 0) continue;
    const match = line.match(/^([ \t]*)/);
    if (match) {
      const indentLength = match[1].length;
      if (indentLength < minIndent) {
        minIndent = indentLength;
      }
    }
  }
  if (minIndent > 0 && minIndent !== Infinity) {
    const indentRegex = new RegExp(`^[ \\t]{${minIndent}}`, 'gm');
    normalized = normalized.replace(indentRegex, '');
  }
  
  return normalized.replace(/\*\*([^\n*]*[^\s\n*]+[^\n*]*)\*\*([\u4e00-\u9fa5a-zA-Z0-9])/g, '**$1** $2');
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
        text: part
          .replace(/!\[[^\]]*]\([^)]+\)/g, '')
          .replace(/\[([^\]]+)]\([^)]+\)/g, '$1')
          .replace(/__([^_]+)__/g, '$1'),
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

  let contentWidthPx = estimateInlineSegmentsWidth(chars, fontSize);
  while (chars.length && contentWidthPx + ellipsisWidth > line.widthPx) {
    chars.pop();
    contentWidthPx = estimateInlineSegmentsWidth(chars, fontSize);
  }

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

function isNarrowInlineChar(char: string): boolean {
  return /^[\w\s'"`|/\\-]$/u.test(char);
}

function isHalfWidthPunctuation(char: string): boolean {
  return /^[,.;:!?()[\]{}<>]$/u.test(char);
}

function estimateInlineSegmentWidth(segment: FragmentInlineSegment, fontSize: number): number {
  const char = segment.text;
  const baseWidth = isNarrowInlineChar(char)
    ? fontSize * 0.56
    : isHalfWidthPunctuation(char)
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
  const gap = 7;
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

function getFragmentLines(fragment: string | undefined, sourceText?: string, selectedLimitOverride?: number): FragmentLine[] {
  const selectedRawLines = normalizeMarkdown(fragment || "No lore excerpt selected")
    .replace(/\r\n?/g, '\n')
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
    .replace(/\r\n?/g, '\n')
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

export function createOgHandler(options: OgHandlerOptions) {
  const { ImageResponse, wikiAvatarUrl } = options;
  const loadFonts = options.loadFonts ?? loadBundledOgFonts;

  return {
    async GET(request: Request) {
      try {
        const origin = getRequestOrigin(request);
        const resolvedWikiAvatarUrl = resolveImageUrl(origin, wikiAvatarUrl) ?? wikiAvatarUrl;
        const shareId = normalizeShareId(getQueryParam(request, 'share'));
        const sharePayload = shareId
          ? await readStoredSharePayload(shareId, options.store)
          : null;
        const shouldRenderExpiredFallback = getQueryParam(request, 'expired') === '1' || Boolean(shareId && !sharePayload);

        if (shouldRenderExpiredFallback) {
          const fonts = await loadFonts();
          return new ImageResponse(renderExpiredShareOg({ wikiAvatarUrl: resolvedWikiAvatarUrl }), getImageResponseOptions(fonts));
        }

        const directFragment = normalizeShareFragment(normalizeDirectShareText(getQueryParam(request, 'fragment')));
        const name = sharePayload?.name ?? getQueryParam(request, 'name');
        const messageParam = sharePayload?.message ?? normalizeShareMessage(normalizeDirectShareText(getQueryParam(request, 'message')));
        const fragment = sharePayload?.fragment ?? directFragment;
        const portrait = sharePayload?.portrait ?? normalizePortraitVariant(getQueryParam(request, 'portrait'));
        const directVersionParam = getQueryParam(request, 'version');
        const directVersion = normalizeVersionKey(directVersionParam);
        if (!sharePayload && directVersionParam !== undefined && directVersion === undefined) {
          return ogErrorResponse('Invalid version', 400);
        }
        if (!sharePayload && !directVersion) {
          return ogErrorResponse('Version is required', 400);
        }
        const version = sharePayload
          ? (sharePayload.version ?? LEGACY_SHARE_VERSION_KEY)
          : directVersion;
        if (!version) {
          return ogErrorResponse('Version is required', 400);
        }
        const rev = fragment ? 2 : (sharePayload?.rev ?? normalizeShareRev(getQueryParam(request, 'rev')) ?? DEFAULT_SHARE_REV);

        if (!name) {
          return ogErrorResponse('Name is required', 400);
        }

        const character = await findDatasetCharacterByName(version, name);
        if (!character) {
          return ogErrorResponse('Character not found', 404);
        }

        const imageUrl = characterPrimaryPortraitFor(character, portrait)?.og.url ?? '';
        const fullImageUrl = resolveImageUrl(origin, imageUrl);
        const customMessage = messageParam || DEFAULT_SHARE_MESSAGE;
        const fonts = await loadFonts();

        return new ImageResponse(
          rev === 2
            ? renderDiscordFragmentOg({ character, fullImageUrl, message: customMessage, fragment, wikiAvatarUrl: resolvedWikiAvatarUrl })
            : renderDiscordDefaultOg({ character, fullImageUrl, message: customMessage, wikiAvatarUrl: resolvedWikiAvatarUrl }),
          getImageResponseOptions(fonts)
        );
      } catch (e: unknown) {
        console.error(e);
        return ogErrorResponse('Failed to generate image', 500);
      }
    },
  };
}

function renderExpiredShareOg({ wikiAvatarUrl }: { wikiAvatarUrl: string }) {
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
                src={wikiAvatarUrl}
                alt={WIKI_SITE_NAME}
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
              Shared from {WIKI_SITE_NAME}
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
            Share expired</div>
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
            Visit {WIKI_SITE_NAME} to continue browsing the character catalog.</div>
        </div>
      </div>
    </div>
  );
}

function renderDiscordDefaultOg({
  character,
  fullImageUrl,
  message,
  wikiAvatarUrl,
}: {
  character: CharacterRecord;
  fullImageUrl: string | null;
  message: string;
  wikiAvatarUrl: string;
}) {
  const aliasesStr = character.aliases.join('、') || "No information available";
  const affiliationStr = character.affiliation || "Unknown";
  const realmStr = displayRealmLabel(character.realm, character.realmTier);
  const isMale = character.gender === '男';
  const isFemale = character.gender === '女';
  const genderColor = getGenderColor(character.gender);
  const embedBorderColor = genderColor;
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
          boxShadow: '0 22px 56px rgba(0, 0, 0, 0.28)',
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
                src={wikiAvatarUrl}
                alt={WIKI_SITE_NAME}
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
              Shared from {WIKI_SITE_NAME}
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
                {isMale && (
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={genderColor} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M16 3h5v5" />
                    <path d="m21 3-6.75 6.75" />
                    <circle cx="10" cy="14" r="5" />
                  </svg>
                )}
                {isFemale && (
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={genderColor} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="9" r="5" />
                    <path d="M12 14v7" />
                    <path d="M9 18h6" />
                  </svg>
                )}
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
              Aliases</span>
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
            Shared character · Daoyuan</div>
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
            {isMale && (
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke={genderColor} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <path d="M16 3h5v5" />
                <path d="m21 3-6.75 6.75" />
                <circle cx="10" cy="14" r="5" />
              </svg>
            )}
            {isFemale && (
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke={genderColor} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="9" r="5" />
                <path d="M12 14v7" />
                <path d="M9 18h6" />
              </svg>
            )}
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
  wikiAvatarUrl,
}: {
  character: CharacterRecord;
  fullImageUrl: string | null;
  message: string;
  fragment: string | undefined;
  wikiAvatarUrl: string;
}) {
  const affiliationStr = character.affiliation || "Unknown";
  const realmStr = displayRealmLabel(character.realm, character.realmTier);
  const realmColor = getRealmColor(character.realmTier);
  const genderColor = getGenderColor(character.gender);
  const isMale = character.gender === '男';
  const isFemale = character.gender === '女';
  const embedBorderColor = genderColor;
  const messageLayout = getOgMessageLayout(message);
  const portraitWidth = Math.round(OG_HEIGHT * REV2_CHARACTER_IMAGE_RATIO);
  const selectedLimit = messageLayout.lineCount >= 3 ? 3 : 4;
  const contextVisualLineLimit = 3;
  const contextVisualLineHeight = 28;
  const fragmentHeight = 418 - (messageLayout.lineCount - 1) * 30;
  const lines = getFragmentLines(fragment, character.rawText, selectedLimit);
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
          boxShadow: '0 22px 56px rgba(0, 0, 0, 0.28)',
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
              {isMale && (
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={genderColor} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M16 3h5v5" />
                  <path d="m21 3-6.75 6.75" />
                  <circle cx="10" cy="14" r="5" />
                </svg>
              )}
              {isFemale && (
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={genderColor} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="9" r="5" />
                  <path d="M12 14v7" />
                  <path d="M9 18h6" />
                </svg>
              )}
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
              Shared from {WIKI_SITE_NAME}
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
                src={wikiAvatarUrl}
                alt={WIKI_SITE_NAME}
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
            Shared excerpt · Daoyuan</div>
        </div>
      </div>
    </div>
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
        gap: tone === 'context' ? '4px' : '7px',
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

  const gap = tone === 'context' ? 4 : 7;
  const contentHeight = lines.reduce(
    (sum, line, index) => sum + getFragmentLineLayout(line, tone, index, line.visualLineLimit ?? maxLinesPerBlock).height,
    0
  );

  return Math.max(minHeight, contentHeight + gap * (lines.length - 1));
}

export const __ogLayoutForTest = {
  createOgHandler,
  fitContextLines,
  getMessageLayout: getOgMessageLayout,
  getSelectedFragmentLayout,
  getFragmentLineLayout,
};
