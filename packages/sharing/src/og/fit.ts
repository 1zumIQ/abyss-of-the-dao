import 'server-only';

const LATIN_WIDTH_EM = 0.58;
const NARROW = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{N}\p{P}\s]$/u;
const FULL_WIDTH_PUNCTUATION = /^[\u2014\u2026\u3000-\u303f\uff00-\uffef]$/u;
/** Punctuation a line must not begin with stays with the character before it. */
const CLOSING_PUNCTUATION = /^[，。、；：？！,.!?;:)\]}）】》」』”’…]$/u;

const graphemes = new Intl.Segmenter('zh', { granularity: 'grapheme' });

export function graphemesOf(text: string): string[] {
  return [...graphemes.segment(text)].map(({ segment }) => segment);
}

/** Roughly how wide text sets, in ems: enough to choose a size before the renderer measures it. */
export function emWidth(text: string): number {
  return graphemesOf(text).reduce((width, char) => (
    width + (NARROW.test(char) && !FULL_WIDTH_PUNCTUATION.test(char) ? LATIN_WIDTH_EM : 1)
  ), 0);
}

/** `text` cut with an ellipsis so that it sets within `ems`. */
export function clampEms(text: string, ems: number): string {
  if (emWidth(text) <= ems) return text;
  let kept = '';
  let width = 1;
  for (const char of graphemesOf(text)) {
    width += emWidth(char);
    if (width > ems) break;
    kept += char;
  }
  return `${kept.trimEnd()}…`;
}

/** The runs a line may break between: a word of narrow letters, or one character with its closing punctuation. */
export function breakableRuns(text: string): string[] {
  const runs: string[] = [];
  for (const char of graphemesOf(text)) {
    const previous = runs.at(-1);
    const joinsWord = previous !== undefined && /[\p{Script=Latin}\p{N}'’-]$/u.test(previous) && /^[\p{Script=Latin}\p{N}'’\s-]/u.test(char);
    if (previous !== undefined && (joinsWord || CLOSING_PUNCTUATION.test(char))) runs[runs.length - 1] = previous + char;
    else runs.push(char);
  }
  return runs;
}

/** A name set upright in columns read from the right, at a size that fits the card's height. */
export type VerticalName = Readonly<{ columns: readonly string[]; fontSize: number }>;

const VERTICAL_NAME_GRAPHEMES = 4;
const VERTICAL_COLUMN_GRAPHEMES = 6;

/**
 * How a name stands beside its portrait: up to four characters large, a
 * longer one small and in two columns, divided at its dot where it has one.
 * Null for a name that does not read upright (Latin letters) or does not fit.
 */
export function verticalName(name: string, sizes: Readonly<{ large: number; small: number }>): VerticalName | null {
  if (/[\p{Script=Latin}\p{Script=Cyrillic}\s]/u.test(name)) return null;
  const whole = graphemesOf(name);
  if (whole.length <= VERTICAL_NAME_GRAPHEMES) return { columns: [name], fontSize: sizes.large };
  const parts = name.split(/[·•・]/u).filter(Boolean);
  const half = Math.ceil(whole.length / 2);
  const columns = parts.length === 2
    ? parts
    : whole.length <= VERTICAL_COLUMN_GRAPHEMES
      ? [name]
      : [whole.slice(0, half).join(''), whole.slice(half).join('')];
  return columns.every((column) => graphemesOf(column).length <= VERTICAL_COLUMN_GRAPHEMES)
    ? { columns, fontSize: sizes.small }
    : null;
}
