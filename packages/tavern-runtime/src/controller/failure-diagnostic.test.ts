import { describe, expect, it } from 'vitest';
import { WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT } from '@daoyuan/domain/tavern';
import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';

import { WorkshopTavernAdapterError, WorkshopTavernMutationConflictError } from '../adapters';
import { WorkshopTavernHostError } from '../host-operations/errors';
import { createHostFailureReport } from '../host-operations/report';

import {
  applyPersistenceEvidence,
  safeFailureDiagnostic,
  WorkshopTavernFinalSessionInvalidatedError,
  wireFailureEvidence,
  type ApplyWriteRecord,
} from './failure-diagnostic';
import { WorkshopTavernApplyReadbackMismatchError } from './readback';
import { WorkshopTavernTargetMaterializationError } from './support';

describe('wire failure diagnostic', () => {
  const host = new WorkshopTavernHostError('host-http-error', 'rejected', undefined, 503);

  it.each([
    [host, 'host-http-error'],
    [new WorkshopTavernAdapterError({ stage: 'ownership-scan' }, { cause: new TypeError('wrapped', { cause: host }) }), 'host-http-error'],
    [new WorkshopTavernAdapterError({ stage: 'ownership-scan', reason: 'worldbook-missing' }), 'worldbook-missing'],
    [new WorkshopTavernMutationConflictError({ conflict: 'target-exists' }), 'conflict-target-exists'],
    [new WorkshopTavernFinalSessionInvalidatedError('reloaded'), 'session-reloaded'],
    [new WorkshopTavernApplyReadbackMismatchError('bindings', 'readback-uncomparable', 'x'), 'readback-uncomparable'],
    [new WorkshopTavernTargetMaterializationError('plan', 'source-marker-kind-mismatch', 'x'), 'source-marker-kind-mismatch'],
    [new Error('a defect'), 'unexpected-error'],
  ])('sends the page the reason the Tavern event carries, wrapped or not (%#)', (failure, reason) => {
    for (const error of [failure, new TypeError('wrapped', { cause: failure })]) {
      const diagnostic = safeFailureDiagnostic(error, { stage: 'content-projection' });
      expect(diagnostic.reason).toBe(reason);
      expect(diagnostic.providerStatus).toBe(reason === 'host-http-error' ? 503 : undefined);
      const report = { operation: 'snapshot capture', traceId: 'trace_12345678', error };
      expect(createHostFailureReport(report).reason).toBe(reason);
      expect(createHostFailureReport({ ...report, diagnostics: { diagnostic } }).reason).toBe(reason);
    }
  });
});

describe('wire failure evidence', () => {
  it('keeps the terminal write and the full confirmed count when writes exceed the limit', () => {
    const writes: ApplyWriteRecord[] = [
      ...Array.from({ length: 17 }, () => ({ target: 'primary-worldbook' as const, outcome: 'confirmed' as const, elapsedMs: 1 })),
      { target: 'managed-worldbook', outcome: 'conflict-not-applied', elapsedMs: 2 },
    ];
    const { persistence } = wireFailureEvidence({ persistence: applyPersistenceEvidence(writes, false) });

    expect(persistence).toMatchObject({
      status: 'recorded',
      completion: 'partial-confirmed',
      confirmedWriteCount: 17,
      omittedWriteCount: 2,
    });
    if (persistence?.status !== 'recorded') throw new TypeError('Expected recorded persistence');
    expect(persistence.writes).toHaveLength(WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT);
    expect(persistence.writes.at(-1)).toEqual({ target: 'managed-worldbook', outcome: 'conflict-not-applied', elapsedMs: 2 });
  });

  it('reports confirmed writes that stopped before the rest were submitted as partial', () => {
    const writes: ApplyWriteRecord[] = [
      { target: 'character-regexes', outcome: 'confirmed', elapsedMs: 3 },
    ];
    // The session closed after the first write, before the Worldbook writes.
    expect(applyPersistenceEvidence(writes, false).completion).toBe('partial-confirmed');
    expect(applyPersistenceEvidence(writes, true).completion).toBe('confirmed');
  });

  it.each(['not-submitted', 'conflict-not-applied'] as const)(
    'keeps an earlier unverified save unknown when a later write is %s',
    (outcome) => {
      const writes: ApplyWriteRecord[] = [
        { target: 'primary-worldbook', outcome: 'unknown', elapsedMs: 1 },
        { target: 'managed-worldbook', outcome, elapsedMs: 2 },
      ];
      expect(applyPersistenceEvidence(writes, false).completion).toBe('unknown');
      writes.unshift({ target: 'character-regexes', outcome: 'confirmed', elapsedMs: 1 });
      expect(applyPersistenceEvidence(writes, false).completion).toBe('partial-unknown');
    },
  );

  it('reports a streamed Worldbook body to the page as the reading phase it already decodes', () => {
    const error = Object.assign(new Error('timed out'), {
      hostOperation: 'getWorldbook',
      timeoutMs: 30_000,
      elapsedMs: 30_005,
      reads: {
        requests: [{
          endpoint: 'worldbook',
          phase: 'downloading-body',
          elapsedMs: 30_005,
          responseMs: 6_526,
          declaredBytes: 5_000_000,
          encoding: 'gzip',
          receivedBytes: 1_200_000,
          lastChunkMs: 9_000,
        }, { endpoint: 'settings', phase: 'settled', elapsedMs: 120, parsedMs: 120, downloadedMs: 100 }],
        omittedCount: 0,
      },
    });

    // The wire rows are strict, so extra body fields would drop the whole section.
    expect(wireFailureEvidence({ error }).hostRead).toEqual({
      status: 'timed-out',
      operation: 'getWorldbook',
      elapsedMs: 30_005,
      deadlineMs: 30_000,
      requests: [
        { endpoint: 'worldbook', phase: 'reading-body', elapsedMs: 30_005, responseMs: 6_526 },
        { endpoint: 'settings', phase: 'settled', elapsedMs: 120 },
      ],
      omittedRequestCount: 0,
    });
  });

  it('finds the host read on the last cause the failure report covers', () => {
    let error: Error = Object.assign(new Error('timed out'), {
      hostOperation: 'getWorldbook', timeoutMs: 30_000, elapsedMs: 30_005,
    });
    for (let index = 0; index < REPORTED_FAILURE_LIMITS.causes; index += 1) {
      error = new Error(`wrapper ${index}`, { cause: error });
    }
    expect(wireFailureEvidence({ error }).hostRead).toMatchObject({ status: 'timed-out', operation: 'getWorldbook' });
    expect(wireFailureEvidence({ error: new Error('beyond', { cause: error }) }).hostRead).toBeUndefined();
  });
});
