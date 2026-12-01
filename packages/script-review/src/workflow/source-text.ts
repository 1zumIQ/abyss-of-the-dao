import 'server-only';

import type { ScriptReviewComment } from '@daoyuan/script-review/domain/report';

type Location = ScriptReviewComment['location'];

const utf8 = new TextEncoder();

/** Start offsets of each line, split by the given terminators. */
export function lineStarts(text: string, terminator: RegExp): readonly number[] {
  const starts = [0];
  for (const match of text.matchAll(terminator)) starts.push(match.index + match[0].length);
  return starts;
}

/** The index of the last value at or before `target` in ascending `values`. */
export function lastIndexAtOrBefore(values: readonly number[], target: number): number {
  let low = 0;
  let high = values.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (values[middle]! <= target) low = middle;
    else high = middle - 1;
  }
  return low;
}

export function fitsUtf8(text: string, maxBytes: number): boolean {
  // Each UTF-16 unit costs at least one and at most three UTF-8 bytes.
  return text.length * 3 <= maxBytes || (text.length <= maxBytes && utf8.encode(text).byteLength <= maxBytes);
}

/** Shortens text to a UTF-8 byte budget, marking a cut with an ellipsis. */
export function clipUtf8(text: string, maxBytes: number): string {
  // Copy short slices by code unit so a stored snippet cannot pin its full source view.
  if (fitsUtf8(text, maxBytes)) return text.split('').join('');
  let clipped = '';
  let bytes = utf8.encode('…').byteLength;
  for (const character of text) {
    bytes += utf8.encode(character).byteLength;
    if (bytes > maxBytes) break;
    clipped += character;
  }
  return `${clipped}…`;
}

function isLowSurrogate(text: string, offset: number): boolean {
  const code = text.charCodeAt(offset);
  return code >= 0xdc00 && code <= 0xdfff;
}

/** Why a location does not resolve, in terms the Agent can correct; `null` when it does. */
export function scriptReviewLocationProblem(text: string, location: Location): string | null {
  if (resolveScriptReviewLocation(text, location) !== null) return null;
  const starts = lineStarts(text, /\n/gu);
  const lineLength = (line: number) => (
    (starts[line] === undefined ? text.length : starts[line]! - 1) - starts[line - 1]!
  );
  for (const [line, column] of [[location.startLine, location.startColumn], [location.endLine, location.endColumn]] as const) {
    if (line > starts.length) return `line ${line} does not exist; the text has ${starts.length} lines`;
    if (column - 1 > lineLength(line)) {
      return `line ${line} has ${lineLength(line)} columns, so a column there can be at most ${lineLength(line) + 1}`;
    }
  }
  return 'it is empty, ends before it starts, names only whitespace or splits a character';
}

/**
 * The text a report location names: `\n`-counted 1-based lines, 1-based UTF-16
 * columns and an exclusive end, as the publishing syntax rule reports them.
 * `null` when the location falls outside the text, splits a character, or
 * names only whitespace, so a cited location always shows code.
 */
export function resolveScriptReviewLocation(text: string, location: Location): string | null {
  const starts = lineStarts(text, /\n/gu);
  const offsetOf = (line: number, column: number): number | null => {
    const lineStart = starts[line - 1];
    if (lineStart === undefined) return null;
    const lineEnd = starts[line] === undefined ? text.length : starts[line]! - 1;
    // The exclusive end may sit just past a line's last character.
    return column - 1 <= lineEnd - lineStart ? lineStart + column - 1 : null;
  };
  const start = offsetOf(location.startLine, location.startColumn);
  const end = offsetOf(location.endLine, location.endColumn);
  if (start === null || end === null || end <= start) return null;
  if (isLowSurrogate(text, start) || (end < text.length && isLowSurrogate(text, end))) return null;
  const cited = text.slice(start, end);
  return cited.trim() === '' ? null : cited;
}
