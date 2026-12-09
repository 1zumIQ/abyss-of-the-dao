import { describe, expect, it } from '@effect/vitest';
import * as Cause from 'effect/Cause';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';

import { causeReport } from '@daoyuan/effect-kit/failure';
import { readFailureSpans, recordFailureSpans } from '@daoyuan/effect-kit/failure-spans';

class LeaseExpired extends Data.TaggedError('LeaseExpired')<{ readonly cause?: unknown }> {}

const readLease = Effect.fn('registry.read-lease')(function* () {
  return yield* new LeaseExpired({});
});
const publish = Effect.fn('publication.publish')(function* () {
  return yield* readLease();
});

describe('causeReport', () => {
  it.effect('names a declared failure and the spans around it, innermost first', () =>
    Effect.gen(function* () {
      const report = causeReport(yield* Effect.flip(Effect.sandbox(publish())));

      expect(report.kind).toBe('failure');
      expect(report.primary?.error).toBeInstanceOf(LeaseExpired);
      expect(report.primary?.spans).toEqual(['registry.read-lease', 'publication.publish']);
    }));

  it.effect('classifies an undeclared throw as a defect and keeps its identity', () =>
    Effect.gen(function* () {
      const thrown = new TypeError('not a function');
      const report = causeReport(yield* Effect.flip(Effect.sandbox(Effect.sync(() => { throw thrown; }))));

      expect(report.kind).toBe('defect');
      expect(report.primary?.error).toBe(thrown);
    }));

  it.effect('reports cancellation as interrupted, with nothing to throw', () =>
    Effect.gen(function* () {
      const report = causeReport(yield* Effect.flip(Effect.sandbox(Effect.interrupt)));

      expect(report).toEqual({ kind: 'interrupted', primary: undefined, others: [] });
    }));

  it('keeps a failed finalizer beside the failure it followed', () => {
    const failure = new LeaseExpired({});
    const cleanup = new Error('release failed');
    const report = causeReport(Cause.combine(Cause.die(cleanup), Cause.fail(failure)));

    expect(report.primary).toMatchObject({ kind: 'failure', error: failure });
    expect(report.others).toMatchObject([{ kind: 'defect', error: cleanup }]);
  });
});

describe('failure spans', () => {
  it('reads back the first spans recorded for an error', () => {
    const error = new Error('first');
    recordFailureSpans(error, ['inner', 'outer']);
    recordFailureSpans(error, ['later']);

    expect(readFailureSpans(error)).toEqual(['inner', 'outer']);
  });

  it.each([undefined, 'text', new Error('unrecorded')])('reads no spans for %o', (value) => {
    expect(readFailureSpans(value)).toEqual([]);
  });
});
