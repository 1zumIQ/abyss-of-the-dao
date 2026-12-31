'use client';

import * as Effect from 'effect/Effect';
import { createCssVariablesTheme, createHighlighterCore, type GrammarState, type HighlighterCore } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { CODE_PAGE_LENGTH } from '@daoyuan/ui/code-pages';

/** `ejs` is author text with template tags, whose JavaScript is highlighted and whose text is not. */
export type CodeLanguage = 'javascript' | 'html' | 'css' | 'json' | 'ejs';

/** A run of code; `color` is one of the `--code-*` tokens, and absent for plain text. */
type CodeToken = Readonly<{ content: string; color?: string }>;
export type CodeTokenLines = readonly (readonly CodeToken[])[];

type GrammarLanguage = Exclude<CodeLanguage, 'ejs'>;

/** Text longer than a page, and longer lines than this, stay plain, so untrusted code cannot occupy the main thread for long. */
const MAX_TOKENIZED_LINE_LENGTH = 2_000;
/**
 * A line cut off half-way miscolours every line after it, and the first code shown pays for compiling its
 * grammar's rules. So a line may take the whole budget, and text that spends it is left plain as a whole.
 */
const TOKENIZE_BUDGET_MS = 1_500;
/** The main thread is released after each batch of about this many characters. */
const BATCH_LENGTH = 16 * 1024;

const THEME_PREFIX = '--shiki-';
const TOKEN_COLORS: Readonly<Record<string, string>> = {
  'token-keyword': 'var(--code-keyword)',
  'token-string': 'var(--code-string)',
  'token-string-expression': 'var(--code-string)',
  'token-link': 'var(--code-string)',
  'token-constant': 'var(--code-value)',
  'token-function': 'var(--code-name)',
  'token-comment': 'var(--code-quiet)',
};
const TAG_COLOR = 'var(--code-tag)';
const DECORATOR = /^[\t ]*@@[a-zA-Z]\w*/;

let highlighter: Promise<HighlighterCore> | undefined;

function getHighlighter(): Promise<HighlighterCore> {
  // eslint-disable-next-line daoyuan-isolate/settled-isolate-state -- loaded only by a browser effect's dynamic import, never during a server render.
  highlighter ??= runPromise(portStep(() => createHighlighterCore({
    themes: [createCssVariablesTheme({ name: 'daoyuan', variablePrefix: THEME_PREFIX, fontStyle: false })],
    langs: [
      import('shiki/langs/javascript.mjs'),
      import('shiki/langs/html.mjs'),
      import('shiki/langs/css.mjs'),
      import('shiki/langs/json.mjs'),
    ],
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  })).pipe(
    // A chunk that failed to load once must not keep every later code block plain.
    Effect.tapError(() => Effect.sync(() => { highlighter = undefined; })),
  ));
  return highlighter;
}

function codeToken(content: string, themeColor: string | undefined, language: GrammarLanguage): CodeToken {
  const name = themeColor?.slice(`var(${THEME_PREFIX}`.length, -1) ?? '';
  // The theme gives an element's name the colour of its attribute values, which are quoted.
  const color = language === 'html' && name === 'token-string-expression' && /^[a-z][\w-]*$/i.test(content)
    ? TAG_COLOR : TOKEN_COLORS[name];
  return color === undefined ? { content } : { content, color };
}

/** Whole lines in batches; each batch continues from the grammar state the last one ended in. */
const tokenizeGrammar = Effect.fn('ui.code-block.tokenize')(function* (
  shiki: HighlighterCore,
  code: string,
  language: GrammarLanguage,
): Effect.fn.Return<CodeTokenLines, unknown> {
  const lines = code.split('\n');
  const tokens: (readonly CodeToken[])[] = [];
  let spent = 0;
  let grammarState: GrammarState | undefined;
  for (let start = 0; start < lines.length;) {
    let end = start;
    let length = 0;
    do length += lines[end++]!.length + 1; while (end < lines.length && length < BATCH_LENGTH);
    if (start > 0) yield* Effect.sleep(0);
    const startedAt = performance.now();
    // A tokenizer failure stays a failure of the highlight, which callers may fall back from.
    const batch = yield* Effect.try({
      try: () => shiki.codeToTokens(lines.slice(start, end).join('\n'), {
        lang: language,
        theme: 'daoyuan',
        grammarState,
        tokenizeMaxLineLength: MAX_TOKENIZED_LINE_LENGTH,
        tokenizeTimeLimit: TOKENIZE_BUDGET_MS,
      }),
      catch: (cause) => cause,
    });
    spent += performance.now() - startedAt;
    if (spent > TOKENIZE_BUDGET_MS) return lines.map((content) => (content ? [{ content }] : []));
    grammarState = batch.grammarState;
    for (const line of batch.tokens) tokens.push(line.map(({ content, color }) => codeToken(content, color, language)));
    start = end;
  }
  return tokens;
});

const tokenizeTemplate = Effect.fn('ui.code-block.tokenize-template')(function* (shiki: HighlighterCore, code: string) {
  const lines: CodeToken[][] = [[]];
  const append = (parts: CodeTokenLines) => parts.forEach((part, index) => {
    if (index > 0) lines.push([]);
    lines.at(-1)!.push(...part);
  });
  // As the reading view has it, a tag still being typed ends with its line.
  for (const part of code.split(/(<%(?:[\s\S]*?%>|[^\n]*))/)) {
    const tag = /^(<%[_=\-#]?)([\s\S]*?)([_-]?%>)?$/.exec(part);
    if (part.startsWith('<%') && tag) {
      append([[{ content: tag[1]!, color: TAG_COLOR }]]);
      if (tag[1] === '<%#') append(tag[2]!.split('\n').map((content) => [{ content, color: 'var(--code-quiet)' }]));
      else if (tag[2]) append(yield* tokenizeGrammar(shiki, tag[2], 'javascript'));
      if (tag[3]) append([[{ content: tag[3], color: TAG_COLOR }]]);
      continue;
    }
    append(part.split('\n').map((content, index) => {
      const decorator = index > 0 || lines.at(-1)!.length === 0 ? DECORATOR.exec(content)?.[0] : undefined;
      if (decorator === undefined) return content ? [{ content }] : [];
      return [{ content: decorator, color: 'var(--code-keyword)' }, { content: content.slice(decorator.length) }];
    }));
  }
  return lines as CodeTokenLines;
});

/**
 * One token list per line of the code, or `null` for text over the limit.
 * Load this module with a dynamic import: it is what brings Shiki into a page.
 * Interrupting it stops waiting, while the shared highlighter keeps loading.
 */
export const highlightCodeTokens = Effect.fn('ui.code-block.highlight')(function* (code: string, language: CodeLanguage) {
  if (code.length > CODE_PAGE_LENGTH) return null;
  const shiki = yield* portStep(getHighlighter);
  return yield* language === 'ejs' ? tokenizeTemplate(shiki, code) : tokenizeGrammar(shiki, code, language);
});
