import { describe, expect, it } from 'vitest';
import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';

import { WorkshopTavernHostError, throwMutationNotSubmitted } from './errors';
import { createHostFailureReport, readHostFailureEvidence, readHostFailureReason } from './report';

describe('host failure report chain', () => {
  it('reads host facts from the error and every cause its report covers', () => {
    const origin = Object.assign(new Error('timed out'), { hostOperation: 'getWorldbook', timeoutMs: 30_000 });
    let reported: Error = origin;
    for (let index = 0; index < REPORTED_FAILURE_LIMITS.causes; index += 1) {
      reported = new Error(`wrapper ${index}`, { cause: reported });
    }
    expect(readHostFailureEvidence(reported)).toEqual({ hostOperation: 'getWorldbook', timeoutMs: 30_000 });

    const beyond = new Error('beyond', { cause: reported });
    expect(readHostFailureEvidence(beyond)).toEqual({});
  });

  it('never mixes the timing of two host operations', () => {
    const read = Object.assign(new Error('read failed'), {
      hostOperation: 'getWorldbook', hostPhase: 'settled-with-error', deadlineMs: 30_000, elapsedMs: 12,
    });
    const timeout = Object.assign(new Error('timed out', { cause: read }), {
      hostOperation: 'readPersistedCharacter', timeoutMs: 5_000, elapsedMs: 5_001,
    });
    expect(readHostFailureEvidence(timeout)).toEqual({
      hostOperation: 'readPersistedCharacter', timeoutMs: 5_000, elapsedMs: 5_001,
    });
  });

  it('counts the owned requests it does not list', () => {
    const requests = Array.from({ length: 18 }, () => ({ endpoint: 'worldbook', phase: 'settled', elapsedMs: 1 }));
    const evidence = readHostFailureEvidence(Object.assign(new Error('timed out'), {
      hostOperation: 'getWorldbook', reads: { requests, omittedCount: 3 },
    }));
    expect(evidence.reads).toHaveLength(16);
    expect(evidence.omittedReadCount).toBe(5);
  });

  it('classifies a failure by the nearest cause that does, never by an owner that could not', () => {
    const host = new WorkshopTavernHostError('host-request-failed', 'request failed');
    const wrapped = new TypeError('adapter failed', { cause: host });
    let unsent: unknown;
    try { throwMutationNotSubmitted(host); } catch (error) { unsent = error; }
    for (const error of [host, wrapped, unsent]) expect(readHostFailureReason(error)).toBe('host-request-failed');
    // A tagged error states its own reason; free text is not one.
    expect(readHostFailureReason(Object.assign(new Error('x', { cause: host }), { _tag: 'Named', reason: 'its-own' }))).toBe('its-own');
    expect(readHostFailureReason(Object.assign(new Error('x', { cause: host }), { _tag: 'Named', reason: 'a private note' })))
      .toBe('host-request-failed');

    const report = createHostFailureReport({
      operation: 'snapshot capture',
      traceId: 'trace_12345678',
      error: wrapped,
      diagnostics: { diagnostic: { stage: 'content-projection', reason: 'unexpected-error' } },
    });
    expect(report).toMatchObject({
      reason: 'host-request-failed',
      classified: true,
      fingerprint: ['tavern', 'snapshot capture', 'host-request-failed', '-'],
    });
  });
});
