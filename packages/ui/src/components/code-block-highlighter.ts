'use client';

import { createHighlighterCore, type HighlighterCore } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';

export type CodeBlockHighlightToken = Readonly<{
  content: string;
  /** Carries the light and dark colors `CodeBlockToken` reads. */
  style: Readonly<Record<string, string>>;
}>;

/** Text beyond these limits stays plain, so untrusted code cannot occupy the main thread for long. */
const MAX_HIGHLIGHT_LENGTH = 16 * 1024;
const MAX_TOKENIZED_LINE_LENGTH = 2_000;
const TOKENIZE_TIME_LIMIT_MS = 100;

let highlighter: Promise<HighlighterCore> | undefined;

function getHighlighter(): Promise<HighlighterCore> {
  // eslint-disable-next-line daoyuan-isolate/settled-isolate-state -- loaded only by a browser effect's dynamic import, never during a server render.
  highlighter ??= createHighlighterCore({
    themes: [import('shiki/themes/github-light.mjs'), import('shiki/themes/github-dark.mjs')],
    langs: [import('shiki/langs/javascript.mjs')],
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  });
  return highlighter;
}

/**
 * One token list per line of JavaScript, or `null` for text over the limit.
 * Load this module with a dynamic import: it is what brings Shiki into a page.
 */
export async function highlightJavaScriptTokens(
  code: string,
): Promise<readonly (readonly CodeBlockHighlightToken[])[] | null> {
  if (code.length > MAX_HIGHLIGHT_LENGTH) return null;
  const shiki = await getHighlighter();
  return shiki.codeToTokens(code, {
    lang: 'javascript',
    themes: { light: 'github-light', dark: 'github-dark' },
    defaultColor: false,
    tokenizeMaxLineLength: MAX_TOKENIZED_LINE_LENGTH,
    tokenizeTimeLimit: TOKENIZE_TIME_LIMIT_MS,
  }).tokens.map((line) => line.map(({ content, htmlStyle }) => ({ content, style: { ...htmlStyle } })));
}
