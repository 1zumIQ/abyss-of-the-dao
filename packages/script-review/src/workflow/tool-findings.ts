import 'server-only';

import { sha256Utf8 } from '@daoyuan/schema/canonical-json-identity';
import { SCRIPT_REVIEW_REPORT_MAX_COMMENTS, type ScriptReviewComment } from '@daoyuan/script-review/domain/report';

import type { ScriptReviewRunnerSpan, ScriptReviewScanResult } from './sandbox';
import { clipUtf8, lastIndexAtOrBefore, lineStarts } from './source-text';

type RiskLevel = ScriptReviewComment['riskLevel'];

/** Tool snippets stay short, so a full set of comments fits one stage's durable step output. */
const TOOL_SNIPPET_MAX_BYTES = 1024;
const VALUE_MAX_BYTES = 300;
const RISK_LEVELS = Object.freeze({ Critical: 'high', Warning: 'medium', Information: 'low' } as const);
// ECMAScript line terminators, which JS-X-Ray's parser counts lines by.
const LINE_TERMINATOR = /\r\n|[\n\r\u2028\u2029]/gu;

const WARNINGS: Readonly<Record<string, readonly [title: string, description: string]>> = {
  'encoded-literal': ['Encoded literal', 'A hexadecimal, Unicode or base64 encoded string literal can hide data or code.'],
  'unsafe-regex': ['Unsafe regular expression', 'This regular expression can backtrack catastrophically (ReDoS).'],
  'unsafe-stmt': ['Dynamic code evaluation', 'eval() or the Function constructor runs code built at run time.'],
  'short-identifiers': ['Short identifiers', 'Identifiers average under 1.5 characters, a sign of minified or obfuscated code.'],
  'suspicious-literal': ['Suspicious literal', 'JS-X-Ray scores this string literal as suspicious.'],
  'suspicious-file': ['Many encoded literals', 'The code contains more than ten encoded literals.'],
  'obfuscated-code': ['Obfuscated code', 'JS-X-Ray detects a high probability of obfuscation (experimental detector).'],
  'crypto.weak-algorithm': ['Weak cryptographic algorithm', 'This code uses a deprecated hash or cipher algorithm.'],
  'shady-link': ['Suspicious link', 'JS-X-Ray considers this URL suspicious, such as a raw IP address or an unusual domain.'],
  'unsafe-command': ['Suspicious command', 'A spawned or executed command looks suspicious (experimental detector).'],
  'unsafe-import': ['Untraceable module load', 'JS-X-Ray cannot follow this module load.'],
  'serialize-environment': ['Environment serialization', 'The code serializes process.env, which can expose secrets.'],
  'data-exfiltration': ['Possible data exfiltration', 'The code may transfer sensitive system data.'],
  'sql-injection': ['Possible SQL injection', 'A query is built from unchecked input.'],
  'monkey-patch': ['Built-in prototype modification', 'The code modifies a built-in prototype.'],
  'prototype-pollution': ['Prototype pollution', 'The code writes through __proto__.'],
  'unsafe-vm-context': ['Unsafe VM context', 'The code runs code in a Node.js VM context.'],
};
const INDICATORS = Object.freeze({
  url: ['Network address', 'The code contains this URL literal.'],
  ip: ['IP address', 'The code contains this IP address literal.'],
  dependency: ['Module load', 'The code loads this module.'],
} as const satisfies Record<ScriptReviewScanResult['indicators'][number]['kind'], readonly [string, string]>);

/** One scanned text: an original script's authored content or one of its derived views. */
export type ScriptReviewScannedView = Readonly<{
  entryId: string;
  view: ScriptReviewComment['view'];
  /** The text comment locations and snippets refer to. */
  text: string;
  /** Where the scanned module starts inside `text`, after a host Markdown fence. */
  moduleOffset: number;
  /** The scanned module text, which JS-X-Ray positions refer to. */
  moduleText: string;
  scan: ScriptReviewScanResult;
}>;

type Finding = Readonly<{
  key: string;
  title: string;
  description: string;
  value: string | null;
  riskLevel: RiskLevel;
  spans: readonly ScriptReviewRunnerSpan[];
}>;

/**
 * Locates findings of one scanned view in its text: JS-X-Ray's lines follow
 * ECMAScript terminators, while report locations count `\n` lines with 1-based
 * UTF-16 columns and an exclusive end, as the publishing syntax rule reports.
 */
function locator(view: ScriptReviewScannedView) {
  const moduleLines = lineStarts(view.moduleText, LINE_TERMINATOR);
  const textLines = lineStarts(view.text, /\n/gu);
  const offsetOf = ({ line, column }: ScriptReviewRunnerSpan['start']) => view.moduleOffset + Math.min(
    (moduleLines[Math.min(line, moduleLines.length) - 1] ?? 0) + column,
    view.moduleText.length,
  );
  const positionOf = (offset: number) => {
    const line = lastIndexAtOrBefore(textLines, offset);
    return { line: line + 1, column: offset - textLines[line]! + 1 };
  };
  const lineAround = (offset: number) => {
    const line = lastIndexAtOrBefore(textLines, offset);
    const start = textLines[line]!;
    const end = textLines[line + 1] === undefined ? view.text.length : textLines[line + 1]! - 1;
    return [start, end] as const;
  };
  // Findings about the whole view anchor at its first non-blank line.
  const firstLine = (() => {
    const blank = /^\s*/u.exec(view.moduleText)![0].length;
    return lineAround(view.moduleOffset + Math.min(blank, Math.max(view.moduleText.length - 1, 0)));
  })();

  return (span: ScriptReviewRunnerSpan | undefined) => {
    let [start, end] = span === undefined ? firstLine : [offsetOf(span.start), offsetOf(span.end)];
    if (end < start) end = start;
    // A blank span shows its whole line, or the view's first line when that is blank too.
    if (view.text.slice(start, end).trim() === '') [start, end] = lineAround(start);
    if (view.text.slice(start, end).trim() === '') [start, end] = firstLine;
    const startPosition = positionOf(start);
    const endPosition = positionOf(end);
    const text = view.text.slice(start, end);
    const snippet = clipUtf8(text, TOOL_SNIPPET_MAX_BYTES);
    return {
      location: {
        startLine: startPosition.line,
        startColumn: startPosition.column,
        endLine: endPosition.line,
        endColumn: endPosition.column,
      },
      snippet,
      clipped: snippet !== text,
    };
  };
}

function* findingsOf(scan: ScriptReviewScanResult): Generator<Finding> {
  for (const warning of scan.warnings) {
    const [title, description] = WARNINGS[warning.kind] ?? [`JS-X-Ray ${warning.kind}`, 'JS-X-Ray reports this pattern.'];
    const collapsed = warning.kind === 'encoded-literal';
    yield {
      key: JSON.stringify(['warning', warning.kind, collapsed ? null : warning.value]),
      title,
      description,
      value: collapsed ? null : warning.value,
      riskLevel: RISK_LEVELS[warning.severity],
      spans: warning.spans,
    };
  }
  if (scan.indicators.length === 0) return;
  // A literal a warning already reports, or an IP inside a reported URL, needs no indicator comment.
  const spanKey = ({ start, end }: ScriptReviewRunnerSpan) => `${start.line}:${start.column}-${end.line}:${end.column}`;
  const reported = new Set(scan.warnings.flatMap(({ spans }) => spans.map(spanKey)));
  const indicators = [...scan.indicators].sort((left, right) => Number(left.kind === 'ip') - Number(right.kind === 'ip'));
  for (const indicator of indicators) {
    const spans = indicator.spans.filter((span) => !reported.has(spanKey(span)));
    if (spans.length === 0) continue;
    for (const span of spans) reported.add(spanKey(span));
    const [title, description] = INDICATORS[indicator.kind];
    yield {
      key: JSON.stringify(['indicator', indicator.kind, indicator.value]),
      title,
      description,
      value: indicator.value,
      riskLevel: 'low',
      spans,
    };
  }
}

/** Keys of a view's findings, which the derived scan compares against. */
export function scriptReviewFindingKeys(scan: ScriptReviewScanResult): Set<string> {
  const keys = new Set<string>();
  for (const finding of findingsOf(scan)) keys.add(finding.key);
  return new Set(Array.from(keys, key => sha256Utf8(key)));
}

/**
 * Appends the view's new findings in source order and records their keys for
 * later views. Returns false as soon as another comment would exceed the report limit.
 */
export function appendScriptReviewToolComments(
  view: ScriptReviewScannedView,
  comments: ScriptReviewComment[],
  reported: Set<string>,
): boolean {
  const groups = new Map<string, { finding: Finding; first?: ScriptReviewRunnerSpan; count: number }>();
  const skipped = new Set<string>();
  for (const finding of findingsOf(view.scan)) {
    let group = groups.get(finding.key);
    if (group === undefined) {
      if (skipped.has(finding.key)) continue;
      const key = sha256Utf8(finding.key);
      if (reported.has(key)) {
        skipped.add(finding.key);
        continue;
      }
      if (comments.length + groups.size >= SCRIPT_REVIEW_REPORT_MAX_COMMENTS) return false;
      reported.add(key);
      group = { finding, count: 0 };
      groups.set(finding.key, group);
    }
    group.count += Math.max(1, finding.spans.length);
    for (const span of finding.spans) {
      const first = group.first?.start;
      if (first === undefined || span.start.line < first.line
        || (span.start.line === first.line && span.start.column < first.column)) group.first = span;
    }
  }

  if (groups.size === 0) return true;
  const locate = locator(view);
  const added = Array.from(groups.values(), ({ finding, first, count }) => {
    const { location, snippet, clipped } = locate(first);
    const notes = [
      count > 1 ? `${finding.description} Found ${count} times in this view; the first is shown.` : finding.description,
      ...(finding.value === null ? [] : [`Value: ${clipUtf8(finding.value, VALUE_MAX_BYTES)}`]),
      ...(first === undefined ? ['It concerns the whole view.'] : []),
      ...(view.view.kind === 'derived' ? ['Only the webcrack output shows it.'] : []),
      ...(clipped ? ['The snippet is shortened.'] : []),
    ];
    return {
      title: finding.title,
      riskLevel: finding.riskLevel,
      entryId: view.entryId,
      view: view.view,
      location,
      snippet,
      explanation: notes.join(' '),
      source: 'js-x-ray',
      evidence: 'demonstrated',
    } satisfies ScriptReviewComment;
  });
  comments.push(...added.sort((left, right) => left.location.startLine - right.location.startLine
    || left.location.startColumn - right.location.startColumn
    || left.title.localeCompare(right.title)));
  return true;
}
