/** How a run of a find pattern reads. A capture group's brackets carry its number. */
type RegexPatternToken = Readonly<{
  kind: 'text' | 'escape' | 'class' | 'quantifier' | 'group' | 'syntax';
  text: string;
  /** The capture group these brackets belong to. */
  group?: number;
}>;

export type RegexPattern = Readonly<{
  tokens: readonly RegexPatternToken[];
  /** One name per capture group in order; null for a group without one. */
  groups: readonly (string | null)[];
}>;

// A name or property ends where its characters do, so an unclosed one never sends the reader to the end of the text.
const ESCAPE = /\\(?:x[\da-f]{2}|u\{[\da-f]+\}|u[\da-f]{4}|c[a-z]|p\{[\w=]*\}|k<[$\p{ID_Continue}]*>|[\s\S])?/iuy;
const CLASS = /\[[^\]\\]*(?:\\[\s\S][^\]\\]*)*\]?/y;
const GROUP = /\((?:\?(?:<([$\p{ID_Continue}]+)>|<[=!]|[:=!]|[a-z-]+:)?)?/iuy;
const QUANTIFIER = /(?:[*+?]|\{\d+(?:,\d*)?\})\??/y;
const TEXT = /[^\\[()*+?{]+/y;

/** Tavern reads `/pattern/flags` as such and any other text as the pattern itself. */
const DELIMITED = /^(\/)([\s\S]+)(\/[a-z]*)$/i;

const REPLACEMENT_MARK = /\$\d+|\$<[$\p{ID_Continue}]+>|\{\{match\}\}/giu;

function matchAt(pattern: RegExp, source: string, index: number): RegExpExecArray | null {
  pattern.lastIndex = index;
  return pattern.exec(source);
}

function readBody(body: string): RegexPattern {
  const tokens: RegexPatternToken[] = [];
  const groups: (string | null)[] = [];
  /** The open brackets: a capture group's number, or null for a group that captures nothing. */
  const open: (number | null)[] = [];
  for (let index = 0; index < body.length;) {
    let token: RegexPatternToken;
    const character = body[index]!;
    if (character === '\\') {
      token = { kind: 'escape', text: matchAt(ESCAPE, body, index)![0] };
    } else if (character === '[') {
      token = { kind: 'class', text: matchAt(CLASS, body, index)![0] };
    } else if (character === '(') {
      const [text, name] = matchAt(GROUP, body, index)!;
      const captures = text === '(' || name !== undefined;
      if (captures) groups.push(name ?? null);
      open.push(captures ? groups.length : null);
      token = captures ? { kind: 'group', text, group: groups.length } : { kind: 'syntax', text };
    } else if (character === ')') {
      const group = open.pop();
      token = group === undefined ? { kind: 'text', text: ')' }
        : group === null ? { kind: 'syntax', text: ')' } : { kind: 'group', text: ')', group };
    } else {
      const quantifier = matchAt(QUANTIFIER, body, index);
      token = quantifier ? { kind: 'quantifier', text: quantifier[0] }
        : { kind: 'text', text: matchAt(TEXT, body, index)?.[0] ?? character };
    }
    tokens.push(token);
    index += token.text.length;
  }
  return { tokens, groups };
}

/**
 * A find pattern cut into runs that together are exactly its text. It reads
 * any text, a broken pattern included, and never runs it.
 */
export function readRegexPattern(source: string): RegexPattern {
  const delimited = DELIMITED.exec(source);
  if (!delimited) return readBody(source);
  const { tokens, groups } = readBody(delimited[2]!);
  return {
    tokens: [{ kind: 'text', text: delimited[1]! }, ...tokens, { kind: 'text', text: delimited[3]! }],
    groups,
  };
}

/** Text cut into runs, marked where Tavern puts the whole match (`$0`, `{{match}}`) or one of these capture groups. */
export function readRegexReplacement(text: string, groups: RegexPattern['groups']) {
  const parts: { text: string; mark: boolean }[] = [];
  let start = 0;
  for (const { 0: mark, index } of text.matchAll(REPLACEMENT_MARK)) {
    const known = mark.startsWith('$<') ? groups.includes(mark.slice(2, -1))
      : mark.startsWith('$') ? Number(mark.slice(1)) <= groups.length : true;
    if (!known) continue;
    if (index > start) parts.push({ text: text.slice(start, index), mark: false });
    parts.push({ text: mark, mark: true });
    start = index + mark.length;
  }
  if (start < text.length) parts.push({ text: text.slice(start), mark: false });
  return parts;
}

/** Runs `format` with every mark held as one plain word, which no formatter takes apart, and puts the marks back. */
export function formatAroundReplacementMarks(source: string, format: (source: string) => string): string {
  let word = 'dymark';
  while (source.includes(word)) word += 'x';
  const marks: string[] = [];
  const held = source.replace(REPLACEMENT_MARK, (mark) => `${word}${marks.push(mark) - 1}_`);
  return format(held).replace(new RegExp(`${word}(\\d+)_`, 'g'), (_, index) => marks[Number(index)]!);
}
