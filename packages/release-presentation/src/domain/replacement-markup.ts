import { portStep } from '@daoyuan/effect-kit/ports';
import * as Effect from 'effect/Effect';

import { formatAroundReplacementMarks } from './regex-pattern';

/** A minified source packs at least this much text into each of its lines. */
const MINIFIED_LINE_LENGTH = 160;
/** The formatter's time grows with the square of a source's length. */
const MAX_TIDIED_LENGTH = 16 * 1024;
/** Its output grows with the depth of the elements; one this many times its source is all indentation. */
const MAX_TIDIED_GROWTH = 8;

/** Whether a replacement puts HTML in the chat: it holds an element's tag. */
export function isMarkup(source: string): boolean {
  return /<\/?[a-z][\w-]*(?:\s[^<>]*)?\/?>/i.test(source);
}

/**
 * Whether a source packs its code into few, very long lines, which no one reads as they are, and is short
 * enough to tidy.
 */
export function isMinified(source: string): boolean {
  return source.length <= MAX_TIDIED_LENGTH && source.length / source.split('\n').length > MINIFIED_LINE_LENGTH;
}

/** Lines break between elements, rules and statements only. The formatter's types leave out its options for embedded CSS. */
const FORMAT = {
  indent_size: 2,
  wrap_line_length: 0,
  max_preserve_newlines: 1,
  css: { newline_between_rules: false },
};

/**
 * Markup with line ends and indentation, and otherwise the same text; null when that would be mostly indentation.
 * The formatter loads with the first call.
 */
export const tidyMarkup = Effect.fn('release-presentation.tidy-markup')(function* (source: string) {
  const { default: beautify } = yield* portStep(() => import('js-beautify'));
  const tidied = yield* Effect.try({
    try: () => formatAroundReplacementMarks(source, (held) => beautify.html(held, FORMAT)),
    catch: (cause) => cause,
  });
  return tidied.length > source.length * MAX_TIDIED_GROWTH ? null : tidied;
});
