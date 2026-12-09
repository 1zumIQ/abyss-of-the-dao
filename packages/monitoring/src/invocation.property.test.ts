import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  readInvocationFacts,
  runInvocation,
  type InvocationFacts,
  type InvocationTrigger,
} from '@daoyuan/monitoring/invocation';

const MINUTE_MS = 60_000;
const NOW = Date.UTC(2026, 11, 8, 12, 0, 0);
// Listed co-resident invocations per record, a documented bound of the record shape.
const LISTED = 8;

const triggerArb = fc.constantFrom<InvocationTrigger>(
  'fetch', 'rpc', 'queue', 'scheduled', 'alarm', 'workflow', 'workflow_step',
);

afterEach(() => {
  vi.useRealTimers();
});

describe('co-resident invocation listing', () => {
  it('lists the most recently started running invocations first, never ones abandoned past every trigger\'s run time', async () => {
    await fc.assert(
      fc.asyncProperty(
        // Abandoned: started longer ago than any trigger runs (a Workflow step's 30 minutes).
        fc.array(fc.record({ trigger: triggerArb, ageMs: fc.integer({ min: 31 * MINUTE_MS, max: 240 * MINUTE_MS }) }), { maxLength: 12 }),
        // Running: started within the shortest run time of any trigger (a fetch's few minutes).
        fc.array(fc.record({ trigger: triggerArb, ageMs: fc.integer({ min: 0, max: 4 * MINUTE_MS }) }), { maxLength: 20 }),
        async (abandoned, running) => {
          vi.useFakeTimers({ toFake: ['Date'] });
          const starts = [
            ...abandoned.map((invocation) => ({ ...invocation, running: false })),
            ...running.map((invocation) => ({ ...invocation, running: true })),
          ].sort((left, right) => right.ageMs - left.ageMs);
          const gates: Array<() => void> = [];
          const settled: Promise<unknown>[] = [];
          const runningSequences: number[] = [];
          for (const start of starts) {
            vi.setSystemTime(NOW - start.ageMs);
            const opened = new Promise<void>((resolve) => gates.push(resolve));
            settled.push(runInvocation({ trigger: start.trigger, operation: 'held' }, () => {
              if (start.running) runningSequences.push(readInvocationFacts().sequence!);
              return opened;
            }));
          }
          vi.setSystemTime(NOW);
          let facts: InvocationFacts | undefined;
          await runInvocation({ trigger: 'fetch', operation: 'reader' }, () => {
            facts = readInvocationFacts();
          });
          for (const open of gates) open();
          await Promise.all(settled);

          const expected = [...runningSequences].reverse();
          expect(facts!.coResident.map(({ sequence }) => sequence)).toEqual(expected.slice(0, LISTED));
          expect(facts!.coResidentOmitted ?? 0).toBe(Math.max(0, expected.length - LISTED));
        },
      ),
      { numRuns: 100, seed: 20261216 },
    );
  });
});
