import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { WorkshopMigrationError } from './migration-contract';
import { formatWorkshopMigrationFailure } from './migration-failure-report';
import { WorkshopMigrationRunError } from './safe-migration-runner';

const SECRET = 'postgres://owner:hunter2@db.internal/workshop?value=secret-row';
const tagArb = fc.stringMatching(/^[0-9]{4}_[a-z]{1,8}$/u);

const progressArb = fc.record({
  alreadyAppliedCount: fc.option(fc.nat({ max: 400 }), { nil: null }),
  committed: fc.uniqueArray(tagArb, { maxLength: 4 }),
  interrupted: fc.option(fc.record({ tag: tagArb, commit: fc.constantFrom('not_committed' as const, 'unknown' as const) }), { nil: null }),
});

// What a driver or pool can throw during cleanup: messages that quote SQL values or hosts.
const cleanupArb = fc.oneof(
  fc.constant(new Error(SECRET)),
  fc.constant(Object.assign(new Error(SECRET), { code: '57P01' })),
  fc.constant(new TypeError(`fetch ${SECRET}`)),
);

describe('Workshop migration failure report', () => {
  it('keeps the run progress whether or not connection cleanup failures wrap it, and never prints a driver message', () => {
    fc.assert(
      fc.property(progressArb, fc.array(cleanupArb, { maxLength: 3 }), fc.boolean(), (progress, cleanups, lockReleaseFailed) => {
        const runFailure = new WorkshopMigrationRunError(
          new WorkshopMigrationError('migration-execution-failed', undefined, { cause: new Error(SECRET) }),
          progress,
          lockReleaseFailed ? new WorkshopMigrationError('migration-lock-release-failed') : null,
        );
        const plain = formatWorkshopMigrationFailure('preview', runFailure);
        const wrapped = formatWorkshopMigrationFailure(
          'preview',
          cleanups.length === 0 ? runFailure : new AggregateError([runFailure, ...cleanups]),
        );

        const committed = `committed in this run: ${progress.committed.length}`;
        expect(wrapped).toContain(committed);
        for (const tag of progress.committed) expect(wrapped).toContain(tag);
        if (progress.interrupted !== null) expect(wrapped).toContain(`${progress.interrupted.tag}:`);
        // Cleanup failures add lines; they never take the run's own lines away.
        for (const line of plain.split('\n')) expect(wrapped.split('\n')).toContain(line);
        expect(wrapped.split('\n').filter((line) => line.includes('connection cleanup failed'))).toHaveLength(cleanups.length);
        expect(wrapped).not.toContain('hunter2');
        expect(wrapped).not.toContain('secret-row');
      }),
      { numRuns: 200, seed: 20261230 },
    );
  });
});
