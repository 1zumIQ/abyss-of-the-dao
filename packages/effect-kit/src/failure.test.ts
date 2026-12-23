import { describe, expect, it } from '@effect/vitest';
import * as Cause from 'effect/Cause';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';

import { causeReport, failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { readFailureKind, readFailureSpans, readRelatedFailures, recordFailureRun } from '@daoyuan/effect-kit/failure-run';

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

describe('failWithRecordedDefects', () => {
  it.effect('fails with a defect as raised and records that it was not declared', () => Effect.gen(function* () {
    const defect = new TypeError('row is not an object');

    const error = yield* Effect.flip(failWithRecordedDefects(Effect.die(defect)));

    expect(error).toBe(defect);
    expect(readFailureKind(defect)).toBe('defect');
  }));

  it.effect('keeps a declared failure first, with the defect beside it', () => Effect.gen(function* () {
    const declared = new LeaseExpired({});
    const finalizer = new RangeError('release failed');

    const error = yield* Effect.flip(failWithRecordedDefects(
      Effect.failCause(Cause.combine(Cause.fail(declared), Cause.die(finalizer))),
    ));

    expect(error).toBe(declared);
    expect(readFailureKind(declared)).toBe('failure');
    expect(readFailureKind(finalizer)).toBe('defect');
    expect(readRelatedFailures(declared)).toEqual([finalizer]);
  }));

  it.effect('leaves a Cause without a defect as it is', () => Effect.gen(function* () {
    const declared = new LeaseExpired({});

    const error = yield* Effect.flip(failWithRecordedDefects(Effect.fail(declared)));

    expect(error).toBe(declared);
    expect(readFailureKind(declared)).toBeUndefined();
  }));
});

describe('an error that leaves nested runs', () => {
  it('keeps the innermost spans and gathers what each run raised beside it', () => {
    const error = new Error('first');
    const [inner, outer] = [new Error('inner cleanup'), new Error('outer cleanup')];
    recordFailureRun(error, { kind: 'failure', spans: ['inner', 'outer'], related: [inner] });
    recordFailureRun(error, { kind: 'failure', spans: ['later'], related: [inner, outer] });

    expect(readFailureSpans(error)).toEqual(['inner', 'outer']);
    expect(readRelatedFailures(error)).toEqual([inner, outer]);
  });

  it.each([['defect', 'failure'], ['failure', 'defect']] as const)('stays a defect when its runs saw a %s, then a %s', (first, then) => {
    const error = new Error('row is not an object');
    recordFailureRun(error, { kind: first });
    recordFailureRun(error, { kind: then });

    expect(readFailureKind(error)).toBe('defect');
  });

  it.each([undefined, 'text', new Error('unrecorded')])('knows nothing about %o', (value) => {
    expect([readFailureKind(value), readFailureSpans(value), readRelatedFailures(value)]).toEqual([undefined, [], []]);
  });
});
