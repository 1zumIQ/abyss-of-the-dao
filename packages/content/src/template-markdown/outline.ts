import { INDENT, MARKS, NESTING_LIMIT, OUTDENT, mark, markText, placeEdges, type Condition, type Token } from './scan';

/** A line of text, or a tag of a condition that holds whole lines. */
type Line = {
  indent: number;
  text: string;
  /** A blank line stands before it. */
  apart: boolean;
  condition?: Condition;
};

const INDENTATION = /^[\t \u00a0\u3000]*/;
const LIST_ITEM = /^([-*+]|\d{1,9}[.)])(?:[\t ]+|$)/;
const QUOTE_MARKS = /^(?:>[\t ]*)+/;
const TABLE_DELIMITER = /^\|?[\t ]*:?-+:?[\t ]*(?:\|[\t ]*:?-+:?[\t ]*)*\|?$/;

const columnWidth = (character: string, column: number) => (character === '\t' ? 4 - column % 4 : 1);

function columnsOf(indentation: string): number {
  let columns = 0;
  for (const character of indentation) columns += columnWidth(character, columns);
  return columns;
}

/** The line without its first `columns` columns of indentation. */
function outdentLine(line: string, columns: number): string {
  const indentation = INDENTATION.exec(line)![0];
  let at = 0;
  for (let column = 0; at < indentation.length && column < columns; at += 1) column += columnWidth(indentation[at]!, column);
  return line.slice(at);
}

/**
 * Turns an outline that authors indent for a model into Markdown that keeps its structure. Every line is its own
 * block and starts at its own margin; lines deeper than a line of text form a group under it, and lines deeper
 * than a list item belong to that item. Quotes and tables keep their lines together, and fences their contents.
 */
export function outlineMarkdown(text: string, tokens: readonly Token[]): string {
  const lines: Line[] = [];
  /** Where each tag of a condition stands in `lines`. */
  const tagLines = new Map<Condition, number[]>();
  let apart = false;
  for (const raw of text.split('\n')) {
    const indentation = INDENTATION.exec(raw)![0];
    const content = raw.slice(indentation.length).trimEnd();
    if (content === '') { apart = true; continue; }
    const indent = columnsOf(indentation);
    let cursor = 0;
    const append = (end: number) => {
      const part = content.slice(cursor, end).trim();
      // Quote marks alone are what is left of a line whose tag moved to its own.
      if (part !== '' && (end - cursor === content.length || part.replace(QUOTE_MARKS, '') !== '')) {
        lines.push({ indent, text: placeEdges(part), apart });
      }
    };
    for (const { 0: found, 1: id, index } of content.matchAll(MARKS)) {
      const token = tokens[Number(id)]!;
      if (token.kind !== 'condition' || !token.condition.block) continue;
      append(index);
      cursor = index + found.length;
      const positions = tagLines.get(token.condition);
      if (positions) positions.push(lines.length);
      else tagLines.set(token.condition, [lines.length]);
      lines.push({ indent, text: found, apart, condition: token.condition });
    }
    append(content.length);
    apart = false;
  }

  const blocks: string[] = [];
  const isCode = (line: string) => line.replace(MARKS, (found, id: string) => (
    ['code', 'include'].includes(tokens[Number(id)]!.kind) ? '' : found
  )).trim() === '';
  /** A line's text with its fences written out: what follows a fence's first line starts at `inner`. */
  const written = (line: string, inner: string, columns: number) => line.replace(MARKS, (found, id: string) => {
    const token = tokens[Number(id)]!;
    if (token.kind !== 'fence') return found;
    return token.source.split('\n')
      .map((fenced, index) => markText(index === 0 ? fenced : inner + outdentLine(fenced, columns)))
      .join('\n');
  });
  /** The end of the lines from `at` on that are deeper than `margin`; a condition stays whole. */
  const deeperEnd = (at: number, end: number, margin: number) => {
    while (at < end && lines[at]!.indent > margin) {
      const { condition } = lines[at]!;
      at = (condition ? tagLines.get(condition)!.at(-1)! : at) + 1;
    }
    return at;
  };

  function writeLines(start: number, end: number, prefix: string, depth: number): void {
    // Template code and conditions stand anywhere in an outline, so only text sets the margin.
    let margin = Infinity;
    for (let at = start; at < end;) {
      const line = lines[at]!;
      if (line.indent > margin && depth < NESTING_LIMIT) {
        const groupEnd = deeperEnd(at, end, margin);
        blocks.push(prefix + mark(INDENT));
        writeLines(at, groupEnd, prefix, depth + 1);
        blocks.push(prefix + mark(OUTDENT));
        at = groupEnd;
        continue;
      }
      if (line.condition) {
        const positions = tagLines.get(line.condition)!;
        positions.forEach((position, index) => {
          blocks.push(prefix + lines[position]!.text);
          const next = positions[index + 1];
          if (next !== undefined) writeLines(position + 1, next, prefix, depth + 1);
        });
        at = positions.at(-1)! + 1;
        continue;
      }
      if (isCode(line.text)) {
        blocks.push(prefix + line.text);
        at += 1;
        continue;
      }
      margin = line.indent;
      const item = LIST_ITEM.exec(line.text);
      if (item) {
        const inner = prefix + ' '.repeat(item[1]!.length + 1);
        const itemEnd = depth < NESTING_LIMIT ? deeperEnd(at + 1, end, margin) : at + 1;
        blocks.push(`${prefix}${item[1]} ${written(line.text.slice(item[0].length), inner, margin + item[0].length)}`);
        writeLines(at + 1, itemEnd, inner, depth + 1);
        at = itemEnd;
        continue;
      }
      let next = at + 1;
      const quoted = line.text.startsWith('>');
      const continues = quoted ? (candidate: string) => candidate.startsWith('>')
        : line.text.includes('|') && next < end && TABLE_DELIMITER.test(lines[next]!.text) ? (candidate: string) => candidate.includes('|')
          : () => false;
      while (next < end && !lines[next]!.apart && !lines[next]!.condition && continues(lines[next]!.text)) next += 1;
      blocks.push(lines.slice(at, next).map(({ text: row, indent }) => {
        const content = prefix + written(row, prefix, indent);
        const marks = quoted ? QUOTE_MARKS.exec(row)![0] : '';
        // Template code on its own line of a quote is a block there too.
        return marks !== '' && row !== marks && isCode(row.slice(marks.length))
          ? [marks, content, marks].map((part) => (part === marks ? prefix + marks.trimEnd() : part)).join('\n')
          : content;
      }).join('\n'));
      at = next;
    }
  }
  writeLines(0, lines.length, '', 0);
  return blocks.join('\n\n');
}
