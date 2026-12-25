import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';
import { readRenderDigest } from '@daoyuan/monitoring/failure-reference';
import { formatFailureReport, joinFailureReports, summarizeFailureCauses } from '@daoyuan/monitoring/failure-report';

const reference = '6f1d2c3b-4a59-4e68-8d7c-1b2a3c4d5e6f';
const serverFailureId = '0a1b2c3d-4e5f-4a6b-9c7d-8e9f0a1b2c3d';

class CodedError extends Error {
  constructor(message: string, readonly code: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'CodedError';
  }
}

function zodError(): z.ZodError {
  const result = z.object({ data: z.object({ code: z.string(), items: z.array(z.number()) }) })
    .safeParse({ data: { code: 1, items: ['x'] } });
  if (result.success) throw new Error('fixture must fail');
  return result.error;
}

describe('canonical failure report', () => {
  // The labels and their order are the copy contract support reads.
  it('lists every shared field in the fixed English order', () => {
    expect(formatFailureReport({
      facts: [['Package', 'mod.example']],
      actionId: 'action-1',
      rayId: '8f3a1b2c3d4e5f60-NRT',
      serverFailureId,
      httpStatus: 503,
      outcome: 'unknown',
      code: 'WORKSHOP_UNAVAILABLE',
      reason: 'upstream_timeout',
      stage: 'response',
      operation: 'publish_release',
      time: Date.UTC(2026, 11, 8, 9, 30, 15, 250),
      release: 'build-42',
      runtime: 'browser',
      app: 'workshop',
      reference,
    })).toBe([
      `Diagnostic ID: ${reference}`,
      'App: workshop',
      'Runtime: browser',
      'Release: build-42',
      'Time (UTC): 2026-12-08T09:30:15Z',
      'Operation: publish_release',
      'Stage: response',
      'Reason: upstream_timeout',
      'Code: WORKSHOP_UNAVAILABLE',
      'Outcome: unknown',
      'HTTP status: 503',
      `Server diagnostic ID: ${serverFailureId}`,
      'Ray ID: 8f3a1b2c3d4e5f60-NRT',
      'Action ID: action-1',
      'Package: mod.example',
    ].join('\n'));
  });

  it('omits the server ID when it is the reference', () => {
    const report = formatFailureReport({ reference, serverFailureId: reference });
    expect(report).toBe(`Diagnostic ID: ${reference}`);
  });

  it.each([
    ['free text', { operation: 'save the draft', code: 'The server said no' }],
    ['a placeholder ID', { reference: '00000000-0000-4000-8000-000000000000' }],
    ['a malformed Ray ID', { rayId: 'injected value' }],
    ['an impossible status', { httpStatus: 42 }],
    ['an invalid time', { time: Number.NaN }],
  ])('leaves out %s instead of truncating it', (_case, input) => {
    expect(formatFailureReport(input)).toBe('');
  });

  it('names a server-rendered failure by its render digest instead of a browser reference', () => {
    expect(formatFailureReport({ reference, renderDigest: '3985550598', operation: 'render_route' }))
      .toBe(['Render digest: 3985550598', 'Operation: render_route'].join('\n'));
  });

  // The server records what readRenderDigest reads; the copied block must name the same values.
  it.each(['3985550598', '0', 'NEXT_HTTP_ERROR_FALLBACK;404', 'NEXT_REDIRECT;replace;/a;307;', '12345678901', ''])(
    'takes %j as the reference exactly when the server would record it as a render digest',
    (digest) => {
      const report = formatFailureReport({ reference, renderDigest: digest });
      expect(report).toBe(readRenderDigest({ digest }) === null
        ? `Diagnostic ID: ${reference}`
        : `Render digest: ${digest}`);
    },
  );

  it('is empty when it knows only the producer, not the failure', () => {
    expect(formatFailureReport({ app: 'wiki', runtime: 'browser', release: 'build-42', time: 0 })).toBe('');
  });

  it('drops facts whose label or value is not audited', () => {
    const report = formatFailureReport({ facts: [
      ['Entry', 'entry-1'],
      ['lowercase label', 'value'],
      ['Field', 'two words'],
      ['Duration (ms)', 1200],
      ['Limit', 1.5],
      ['Detected', -1],
    ] });
    expect(report.split('\n')).toEqual(['Entry: entry-1', 'Duration (ms): 1200']);
  });
});

describe('cause chain summary', () => {
  it('names each cause and its code but never its message', () => {
    const secret = 'card text with a private name';
    const error = new CodedError(secret, 'DRAFT_SAVE_FAILED', { cause: new TypeError(secret) });
    const report = formatFailureReport({ error });
    expect(report.split('\n')).toEqual(['Error: CodedError [DRAFT_SAVE_FAILED]', 'Cause 1: TypeError']);
    expect(report).not.toContain(secret);
  });

  it('summarizes Zod issues by path and code', () => {
    expect(summarizeFailureCauses(zodError())).toEqual([
      'ZodError (data.code invalid_type; data.items[0] invalid_type)',
    ]);
  });

  it('keeps only the position of record keys that are not identifiers', () => {
    const result = z.record(z.string(), z.number()).safeParse({ 'Ming Yue': 'x' });
    expect(result.success).toBe(false);
    expect(summarizeFailureCauses(result.error)[0]).toBe('ZodError ([<key>] invalid_type)');
  });

  it('stops at the linked-error limit and at a cycle', () => {
    let deep: Error = new Error('root');
    for (let index = 0; index < 10; index += 1) deep = new Error('wrap', { cause: deep });
    expect(summarizeFailureCauses(deep)).toHaveLength(REPORTED_FAILURE_LIMITS.causes + 1);

    const cyclic = new Error('a');
    cyclic.cause = new RangeError('b', { cause: cyclic });
    expect(summarizeFailureCauses(cyclic)).toEqual(['Error', 'RangeError']);
  });

  it('describes thrown values that are not errors by type only', () => {
    expect(summarizeFailureCauses('private text')).toEqual(['non-error (string)']);
    expect(summarizeFailureCauses(new Error('x', { cause: null }))).toEqual(['Error', 'non-error (null)']);
  });

  it('names a fetch deadline or abort as the log record does', () => {
    const failed = new Error('request failed', { cause: new DOMException('private detail', 'TimeoutError') });
    expect(summarizeFailureCauses(failed)).toEqual(['Error', 'TimeoutError']);
    expect(summarizeFailureCauses(new DOMException('', 'free text name'))).toEqual(['Object']);
  });

  it('names a value it cannot inspect an object', () => {
    const { proxy, revoke } = Proxy.revocable(new Error('x'), {});
    revoke();
    expect(summarizeFailureCauses(proxy)).toEqual(['Object']);
  });

  it('never runs a getter of the reported value', () => {
    const hostile = Object.create(Error.prototype, {
      code: { get: () => { throw new Error('getter ran'); } },
      cause: { get: () => { throw new Error('getter ran'); } },
    }) as Error;
    expect(summarizeFailureCauses(hostile)).toEqual(['Error']);
  });
});

describe('several failures', () => {
  it('separates reports with a blank line and skips empty ones', () => {
    expect(joinFailureReports([`Diagnostic ID: ${reference}`, '', 'Operation: read'])).toBe(
      `Diagnostic ID: ${reference}\n\nOperation: read`,
    );
  });
});
