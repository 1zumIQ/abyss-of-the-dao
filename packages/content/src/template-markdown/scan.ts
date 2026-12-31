/** What a condition's tag does: opens it, starts another branch, or ends it. */
export type ConditionPart = 'if' | 'elseIf' | 'else' | 'end';

/** Tags that pair up around text, in source order: `if`, any further branches, `end`. */
export type Condition = {
  tags: TemplateTag[];
  /** Its tags stand on more than one line, so it holds whole lines and not part of a sentence. */
  block: boolean;
};

/** One template tag or `@@` decorator line, at its place in the source. */
export type TemplateTag = {
  source: string;
  start: number;
  end: number;
} & (
  | { kind: 'code' }
  | { kind: 'output'; expression: string }
  | { kind: 'include'; expression: string; name: string }
  | { kind: 'condition'; condition: Condition; part: ConditionPart; test: string }
);

/** A fenced block, kept whole; its lines still have their place in the outline. */
type Fence = { kind: 'fence'; source: string };

export type Token =
  | TemplateTag
  | Fence
  | { kind: 'text'; source: string }
  | { kind: 'indent'; source: string }
  | { kind: 'outdent'; source: string };

/**
 * A token stands in the text as its number between two of this character. It reads as one letter-like word, so
 * Markdown finds nothing in it, and a tag name cannot start with it.
 */
const MARK = '\uE000';
/** Punctuation that Markdown has no use for: with it beside the token, that side reads as punctuation. */
const EDGE = '\u2058';
export const mark = (token: number): string => `${MARK}${token}${MARK}`;
export const MARKS = /\u2058?\uE000(\d+)\uE000\u2058?/g;

/** The outline's own tokens: a group of deeper lines starts and ends. */
export const INDENT = 0;
export const OUTDENT = 1;
const OWN_MARK = 2;
const OWN_EDGE = 3;
const TILDE = 4;
const punctuationMark = (token: number): string => EDGE + mark(token) + EDGE;

/**
 * Text with the source's own marks and edges as tokens, and its single tildes: `0~5` is a range and strikes nothing
 * out. An escaped tilde already does not.
 */
export const markText = (text: string): string => (
  text.replace(/\uE000|\u2058|(?<![~\\])((?:\\\\)*)~(?!~)/g, (found, escapes: string | undefined) => (
    found === MARK ? mark(OWN_MARK) : found === EDGE ? punctuationMark(OWN_EDGE) : escapes + punctuationMark(TILDE)
  ))
);

/** A delimiter run between punctuation and a token, on either side of the token. */
const RUN_AFTER_PUNCTUATION = /(?<=(?![*_~\\])[\p{P}\p{S}])(?:\*+|_+|~~)(?=\uE000)/gu;
const RUN_BEFORE_PUNCTUATION = /(?<=\uE000)(?:\*+|_+|~~)(?=(?![*_~\\])[\p{P}\p{S}])/gu;

/**
 * Gives a token an edge where the formatting beside it needs one. A token is a letter to Markdown, which is right for
 * `的**<%= x %>**点`. Between punctuation and a letter, though, a run can only open or only close: the second one of
 * `**好感度：**<%= x %>` could not close. Punctuation on both sides lets it do either.
 */
export const placeEdges = (line: string): string => (
  line.replace(RUN_AFTER_PUNCTUATION, `$&${EDGE}`).replace(RUN_BEFORE_PUNCTUATION, `${EDGE}$&`)
);

/** Containers nested deeper than this stay flat, so hostile text cannot exhaust a renderer's stack. */
export const NESTING_LIMIT = 32;

/** Decorator lines, fences behind any quote or list markers, tags and code spans. */
const SYNTAX = /^[\t \u00a0\u3000]*(?:>[\t ]*)*(?<decorator>@@[a-zA-Z][^\n]*)|^(?<prefix>(?:[\t >]|[-*+][\t ]|\d{1,9}[.)][\t ])*)(?<fence>`{3,}(?=[^`\n]*$)|~{3,})|<%|`+/gm;
const INCLUDE = /^(?:await\s+)?(?:getwi|getWorldInfo)\s*\(\s*(?:null|''|"")\s*,\s*('(?:\\.|[^'\\\n])+'|"(?:\\.|[^"\\\n])+"|`(?:\\.|[^`\\$])+`)\s*\)\s*;?$/;

function lineEnd(source: string, from: number): number {
  const end = source.indexOf('\n', from);
  return end < 0 ? source.length : end;
}

/** Each backtick run's end of the code span it opens: the next run of its length on the line. */
function codeSpanEnds(source: string): ReadonlyMap<number, number> {
  const ends = new Map<number, number>();
  const last = new Map<number, number>();
  for (const { 0: run, index } of source.matchAll(/`+|\n/g)) {
    if (run === '\n') { last.clear(); continue; }
    const opened = last.get(run.length);
    if (opened !== undefined) ends.set(opened, index + run.length);
    last.set(run.length, index);
  }
  return ends;
}

/** Where a fence ends: its closing line, the end of its quote, or the end of the source. */
function fenceEnd(source: string, start: number, marks: string, quoted: boolean): { end: number; closed: boolean } {
  let end = lineEnd(source, start);
  while (end < source.length) {
    const next = lineEnd(source, end + 1);
    const line = source.slice(end + 1, next);
    if (quoted && !/^[\t ]*>/.test(line)) return { end, closed: true };
    end = next;
    const text = line.replace(/^[\t >]+/, '').trimEnd();
    if (text.startsWith(marks) && text.replaceAll(marks[0]!, '') === '') return { end, closed: true };
  }
  return { end, closed: quoted };
}

/** The brackets of JavaScript, with those inside its strings and comments passed over. */
function brackets(code: string): { bracket: string; index: number }[] {
  const pattern = /'(?:\\[\s\S]|[^'\\\n])*'?|"(?:\\[\s\S]|[^"\\\n])*"?|`(?:\\[\s\S]|[^`\\])*`?|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|[(){}]/g;
  return [...code.matchAll(pattern)].flatMap(({ 0: bracket, index }) => ('(){}'.includes(bracket) ? [{ bracket, index }] : []));
}

/** The braces of a script that other scripts must match: those it closes, then those it opens. */
function openBraces(code: string): { closes: number; opens: number } {
  let closes = 0;
  let opens = 0;
  for (const { bracket } of brackets(code)) {
    if (bracket === '{') opens += 1;
    else if (bracket === '}' && opens > 0) opens -= 1;
    else if (bracket === '}') closes += 1;
  }
  return { closes, opens };
}

/** Reads a script that is nothing but one part of an `if` statement. */
function conditionPart(code: string): { part: ConditionPart; test: string } | null {
  if (code === '}' || code === '};') return { part: 'end', test: '' };
  const [head, follows, tests] = /^(\}\s*else\b)?\s*(if\s*(?=\())?/.exec(code)!;
  if (!follows && !tests) return null;
  let end = head.length;
  if (tests) {
    let depth = 0;
    for (const { bracket, index } of brackets(code)) {
      if (index < end) continue;
      if (bracket === '(') depth += 1;
      else if (bracket === ')') depth -= 1;
      if (depth === 0) { end = index + 1; break; }
    }
    if (depth !== 0 || end === head.length) return null;
  }
  if (code.slice(end).trim() !== '{') return null;
  return {
    part: !follows ? 'if' : tests ? 'elseIf' : 'else',
    test: code.slice(head.length + 1, end - 1).trim(),
  };
}

/**
 * Reads the template tags of a text without running any: its text with each tag and fenced block as a token, and
 * those tokens. Tags in code spans and fences are examples, not tags. The tags of an `if` statement that pair up
 * are one condition; every other script is code.
 */
export function scanTemplate(source: string): { text: string; tokens: Token[]; hasTags: boolean } {
  const tokens: Token[] = [
    { kind: 'indent', source: '' },
    { kind: 'outdent', source: '' },
    { kind: 'text', source: MARK },
    { kind: 'text', source: EDGE },
    { kind: 'text', source: '~' },
  ];
  let text = '';
  let hasTags = false;
  let line = 0;
  let cursor = 0;
  let newline = source.indexOf('\n');
  /** What each open brace belongs to: a condition with the line it started on, or other code. */
  const open: ({ condition: Condition; line: number } | null)[] = [];
  const paired = new Set<Condition>();

  const append = (end: number) => {
    for (; newline >= 0 && newline < end; newline = source.indexOf('\n', newline + 1)) if (newline >= cursor) line += 1;
    text += markText(source.slice(cursor, end));
    cursor = end;
  };
  const replace = (start: number, end: number, token: Token) => {
    append(start);
    text += mark(tokens.length);
    tokens.push(token);
    cursor = end;
  };
  const readScript = (code: string): Pick<Extract<TemplateTag, { kind: 'condition' }>, 'condition' | 'part' | 'test'> | null => {
    const read = conditionPart(code);
    const top = open.at(-1);
    if (read?.part === 'if' && open.length < NESTING_LIMIT) {
      const condition: Condition = { tags: [], block: false };
      open.push({ condition, line });
      return { ...read, condition };
    }
    const last = top?.condition.tags.at(-1);
    if (read && read.part !== 'if' && top && (read.part === 'end' || (last?.kind === 'condition' && last.part !== 'else'))) {
      if (read.part === 'end') {
        open.pop();
        top.condition.block = line > top.line;
        paired.add(top.condition);
      }
      return { ...read, condition: top.condition };
    }
    const { closes, opens } = openBraces(code);
    open.length = Math.max(0, open.length - closes);
    for (let count = 0; count < opens; count += 1) open.push(null);
    return null;
  };

  let spanEnds: ReadonlyMap<number, number> | undefined;
  let lastClosingTag: number | undefined;
  SYNTAX.lastIndex = 0;
  for (let match = SYNTAX.exec(source); match; match = SYNTAX.exec(source)) {
    const { decorator, prefix = '', fence } = match.groups!;
    if (decorator !== undefined) {
      hasTags = true;
      const end = match.index + match[0].length;
      replace(end - decorator.length, end, { kind: 'code', source: decorator, start: end - decorator.length, end });
    } else if (fence !== undefined) {
      const start = match.index + prefix.length;
      const { end, closed } = fenceEnd(source, start, fence, prefix.includes('>'));
      // The outline can continue after a fence the source leaves open.
      replace(start, end, { kind: 'fence', source: source.slice(start, end) + (closed ? '' : `\n${fence}`) });
    } else if (match[0] !== '<%') {
      spanEnds ??= codeSpanEnds(source);
      const end = source[match.index - 1] === '\\' ? undefined : spanEnds.get(match.index);
      if (end !== undefined) SYNTAX.lastIndex = end;
      continue;
    } else {
      hasTags = true;
      const start = match.index;
      append(start);
      lastClosingTag ??= source.lastIndexOf('%>');
      const closed = start + 2 <= lastClosingTag;
      // A tag still being typed ends with its line.
      const end = closed ? source.indexOf('%>', start + 2) + 2 : lineEnd(source, start);
      const tag = { source: source.slice(start, end), start, end };
      const code = tag.source.slice(2, closed ? -2 : undefined).replace(/^[_=\-#%]/, '').replace(/[_-]$/, '').trim();
      const type = source[start + 2]!;
      if (!closed || type === '#' || type === '%') replace(start, end, { ...tag, kind: 'code' });
      else if (type === '=' || type === '-') {
        const name = INCLUDE.exec(code)?.[1]?.slice(1, -1).replace(/\\(.)/g, '$1');
        replace(start, end, name === undefined
          ? { ...tag, kind: 'output', expression: code }
          : { ...tag, kind: 'include', expression: code, name });
      } else {
        const part = readScript(code);
        const token: TemplateTag = part ? { ...tag, kind: 'condition', ...part } : { ...tag, kind: 'code' };
        if (token.kind === 'condition') token.condition.tags.push(token);
        replace(start, end, token);
      }
    }
    SYNTAX.lastIndex = cursor;
  }
  append(source.length);
  // A condition other code cut short, or that never ends, is code.
  const settled = tokens.map((token): Token => (
    token.kind === 'condition' && !paired.has(token.condition)
      ? { kind: 'code', source: token.source, start: token.start, end: token.end }
      : token
  ));
  return { text, tokens: settled, hasTags };
}
