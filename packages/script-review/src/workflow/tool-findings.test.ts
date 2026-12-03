import { describe, expect, it } from 'vitest';

import type { ScriptReviewComment } from '@daoyuan/script-review/domain/report';
import { tavernHelperScriptModule } from '@daoyuan/rules/entry';

import {
  SCRIPT_REVIEW_TOOLS,
  type ScriptReviewRunnerSpan,
  type ScriptReviewScanResult as Scan,
} from './sandbox';
import {
  scriptReviewFindingKeys,
  appendScriptReviewToolComments,
  type ScriptReviewScannedView,
} from './tool-findings';

function span(line: number, startColumn: number, endColumn: number): ScriptReviewRunnerSpan {
  return { start: { line, column: startColumn }, end: { line, column: endColumn } };
}

const entryId = 'entry_019b1022-8a8e-7a86-96e8-3d458ac32001';

function original(content: string, warnings: Scan['warnings'], indicators: Scan['indicators'] = []): ScriptReviewScannedView {
  const module = tavernHelperScriptModule(content);
  return {
    entryId,
    view: { kind: 'original' },
    text: content,
    moduleOffset: module.offset,
    moduleText: module.code,
    scan: { ok: true, operation: 'scan', version: SCRIPT_REVIEW_TOOLS[0].version, warnings, indicators },
  };
}

function commentsFor(view: ScriptReviewScannedView, reported = new Set<string>()) {
  const comments: ScriptReviewComment[] = [];
  if (!appendScriptReviewToolComments(view, comments, reported)) throw new Error('Too many findings');
  return comments;
}

describe('Script Review tool findings', () => {
  it('locates findings in the authored content behind a host Markdown fence', () => {
    const content = '```js\r\nconst a = 1;\u2028eval(a);\r\n```\r\n';
    // JS-X-Ray counts U+2028 as a line break; the report counts only \n lines.
    const [comment] = commentsFor(original(content, [{
      kind: 'unsafe-stmt',
      value: 'eval',
      severity: 'Warning',
      spans: [span(2, 0, 7)],
    }]));

    expect(comment).toMatchObject({
      location: { startLine: 2, startColumn: 14, endLine: 2, endColumn: 21 },
      snippet: 'eval(a)',
    });
  });

  it('collapses repeats into one comment at the first occurrence with a count', () => {
    const content = "a('\\x41');\nb('\\x42');\nc('\\x43');\n";
    const comments = commentsFor(original(content, [
      { kind: 'encoded-literal', value: "'\\x42'", severity: 'Information', spans: [span(2, 2, 9)] },
      { kind: 'encoded-literal', value: "'\\x41'", severity: 'Information', spans: [span(1, 2, 9)] },
      { kind: 'encoded-literal', value: "'\\x43'", severity: 'Information', spans: [span(3, 2, 9)] },
    ]));

    expect(comments).toEqual([expect.objectContaining({
      title: 'Encoded literal',
      riskLevel: 'low',
      location: { startLine: 1, startColumn: 3, endLine: 1, endColumn: 10 },
      explanation: expect.stringContaining('Found 3 times in this view; the first is shown.'),
    })]);
    expect(comments[0]!.explanation).not.toContain('Value:');
  });

  it('reports each literal once, through its most specific finding', () => {
    const content = "load('http://203.0.113.7/a.js');\n";
    const url = [span(1, 5, 30)];
    const comments = commentsFor(original(content, [
      { kind: 'shady-link', value: 'http://203.0.113.7/a.js', severity: 'Information', spans: url },
    ], [
      { kind: 'ip', value: '203.0.113.7', spans: url },
      { kind: 'url', value: 'http://203.0.113.7/a.js', spans: url },
      { kind: 'url', value: 'https://example.top/b', spans: [span(1, 0, 4)] },
    ]));

    expect(comments.map(({ title }) => title)).toEqual(['Network address', 'Suspicious link']);
  });

  it('anchors whole-view findings at the first code line and shortens long snippets', () => {
    const content = `\n\n${'x'.repeat(2_000)};\n`;
    const [comment] = commentsFor(original(content, [
      { kind: 'obfuscated-code', value: 'obfuscator.io', severity: 'Critical', spans: [] },
    ]));

    expect(comment).toMatchObject({
      riskLevel: 'high',
      location: { startLine: 3, startColumn: 1, endLine: 3, endColumn: 2_002 },
      explanation: 'JS-X-Ray detects a high probability of obfuscation (experimental detector). '
        + 'Value: obfuscator.io It concerns the whole view. The snippet is shortened.',
    });
    expect(new TextEncoder().encode(comment!.snippet).byteLength).toBeLessThanOrEqual(1_024);
    expect(comment!.snippet.endsWith('…')).toBe(true);
  });

  it('omits findings a script already reported in another view', () => {
    const view = original('eval(a);', [{ kind: 'unsafe-stmt', value: 'eval', severity: 'Warning', spans: [span(1, 0, 7)] }]);

    expect(commentsFor(view, scriptReviewFindingKeys(view.scan))).toEqual([]);
  });
});
