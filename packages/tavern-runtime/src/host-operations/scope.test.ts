// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';

import { HostOperationEndedError, WorkshopTavernHostError } from './errors';
import type { HostFailureReport } from './report';
import { createHostOperationScope, runHostOperation } from './scope';

function recordingReporter() {
  const reports: HostFailureReport[] = [];
  return { reports, reporter: (report: HostFailureReport) => { reports.push(report); } };
}

describe('host operation scopes', () => {
  it('releases every owned resource once, however the operation ends', () => {
    for (const end of [
      (scope: ReturnType<typeof createHostOperationScope>) => scope.end(),
      (scope: ReturnType<typeof createHostOperationScope>) => scope.end('superseded'),
      (scope: ReturnType<typeof createHostOperationScope>) => scope.fail(new Error('host stalled')),
    ]) {
      const scope = createHostOperationScope({ operation: 'content runtime refresh' });
      const child = scope.child('worldbook read');
      const releases: string[] = [];
      scope.defer(() => releases.push('subscription'));
      child.defer(() => releases.push('request'));
      end(scope);
      end(scope);
      expect(releases.sort()).toEqual(['request', 'subscription']);
      expect(child.ended).toBe(true);
      expect(child.signal.aborted).toBe(true);
    }
  });

  it('keeps the parent running when a child ends and withdraws the child from it', () => {
    const scope = createHostOperationScope({ operation: 'snapshot capture' });
    const child = scope.child('settings read');
    child.end();
    expect(scope.ended).toBe(false);
    expect(child.signal.reason).toMatchObject({ ending: 'completed' });
  });

  it('ends with an external lifetime', () => {
    const lifetime = new AbortController();
    const scope = createHostOperationScope({ operation: 'creator opening', signal: lifetime.signal });
    lifetime.abort(new HostOperationEndedError('session-invalid'));
    expect(scope.signal.reason).toMatchObject({ ending: 'session-invalid' });
  });

  it('never reports an expected ending, even when it arrives as a failure', async () => {
    const { reports, reporter } = recordingReporter();
    const scope = createHostOperationScope({ operation: 'prepared apply', reporter });
    scope.fail(new HostOperationEndedError('cancelled'));
    expect(scope.signal.reason).toMatchObject({ ending: 'cancelled' });

    const superseded = createHostOperationScope({ operation: 'content runtime refresh', reporter });
    const outcome = await runHostOperation(superseded, async (current) => {
      current.end('superseded');
      // A request interrupted by the ending fails like any other request.
      throw new WorkshopTavernHostError('host-request-failed', 'SillyTavern request failed');
    });
    expect(outcome).toEqual({ kind: 'ended', ending: 'superseded' });
    expect(reports).toEqual([]);
  });

  it('reports a root failure once with its trace, fingerprint and evidence', async () => {
    const { reports, reporter } = recordingReporter();
    const scope = createHostOperationScope({ operation: 'prepared apply', actionId: 'action_12345678', reporter });
    const timeout = Object.assign(new WorkshopTavernHostError('host-operation-timeout', 'timed out'), {
      hostOperation: 'readWorkshopWorldbookSnapshot',
      worldbookName: 'Private book',
      timeoutMs: 30_000,
      privateNote: 'card text',
    });
    const wrapped = new TypeError('Final snapshot capture failed', { cause: timeout });

    const outcome = await runHostOperation(scope, async (current) => {
      const read = current.child('final capture');
      read.fail(timeout);
      throw wrapped;
    });

    expect(outcome).toEqual({ kind: 'failed', error: wrapped });
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      operation: 'final capture',
      traceId: 'action_12345678',
      actionId: 'action_12345678',
      reason: 'host-operation-timeout',
      fingerprint: ['tavern', 'final capture', 'host-operation-timeout', 'readWorkshopWorldbookSnapshot'],
      error: timeout,
      evidence: { hostOperation: 'readWorkshopWorldbookSnapshot', timeoutMs: 30_000 },
    });
    expect(JSON.stringify(reports[0]!.evidence)).not.toMatch(/Private book|card text/u);
  });

  it('reports a classified failure class once per trace', () => {
    const { reports, reporter } = recordingReporter();
    const scope = createHostOperationScope({ operation: 'content runtime refresh', reporter });
    const stalled = (message: string) => new WorkshopTavernHostError('host-request-failed', message);
    scope.child('worldbook read').fail(stalled('first'));
    scope.child('worldbook read').fail(stalled('second'));
    scope.child('settings read').fail(stalled('third'));
    expect(reports.map((report) => (report.error as Error).message)).toEqual(['first', 'third']);
  });

  it('reports distinct unclassified failures of one operation and leaves their grouping to the exception', () => {
    const { reports, reporter } = recordingReporter();
    const scope = createHostOperationScope({ operation: 'content runtime refresh', reporter });
    scope.child('worldbook read').fail(new TypeError('first defect'));
    scope.child('worldbook read').fail(new RangeError('second defect'));
    expect(reports.map((report) => [report.reason, report.fingerprint])).toEqual([
      ['unexpected-error', ['{{ default }}', 'tavern', 'tavern', 'worldbook read']],
      ['unexpected-error', ['{{ default }}', 'tavern', 'tavern', 'worldbook read']],
    ]);
  });

  it('owner diagnostics name the reason and travel with the report', () => {
    const { reports, reporter } = recordingReporter();
    createHostOperationScope({ operation: 'apply preparation', reporter }).fail(new Error('plan invalid'), {
      diagnostic: { stage: 'plan-validation', field: 'plan', reason: 'schema-invalid' },
      partial: false,
    });
    expect(reports[0]).toMatchObject({
      reason: 'schema-invalid',
      fingerprint: ['tavern', 'apply preparation', 'schema-invalid', '-'],
      diagnostics: { partial: false },
    });
  });

  it('reports a thrown non-Error value as it was thrown, under a fixed reason', () => {
    const { reports, reporter } = recordingReporter();
    const thrown = { code: 'invalid-regex' };
    createHostOperationScope({ operation: 'message handling', reporter }).fail(thrown);
    expect(reports[0]).toMatchObject({ reason: 'non-error-thrown', classified: false, error: thrown });
  });

  it('still reports a failure after its operation completed', async () => {
    const { reports, reporter } = recordingReporter();
    const scope = createHostOperationScope({ operation: 'post-apply runtime refresh', reporter });
    const late = new Error('late failure');
    const outcome = await runHostOperation(scope, (current) => {
      current.end();
      throw late;
    });
    expect(outcome).toEqual({ kind: 'failed', error: late });
    expect(reports.map((report) => report.error)).toEqual([late]);
  });

  it('keeps reporting failures that a reporter throws on', () => {
    const scope = createHostOperationScope({
      operation: 'bootstrap',
      reporter: () => { throw new Error('reporter broke'); },
    });
    expect(() => scope.fail(new Error('host missing'))).not.toThrow();
  });

  it('rejects work started after its scope ended', async () => {
    const work = vi.fn();
    const scope = createHostOperationScope({ operation: 'snapshot capture' });
    scope.end('cancelled');
    await expect(runHostOperation(scope, work)).resolves.toEqual({ kind: 'ended', ending: 'cancelled' });
    expect(work).not.toHaveBeenCalled();
  });
});
