import { join } from 'node:path';

import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';

import { formatCliFailure } from '@daoyuan/cli/failure';
import { stepRecordSchema, type StepRecord } from '@daoyuan/cli/operation';
import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { fork } from '@daoyuan/effect-kit/run';
import * as z from 'zod';

import { outcomeFields, type Envelope } from './envelope';
import type { RunDirectory } from './run-directory';
import { OUTCOME_FILE, writeJsonAtomically } from './run-directory';

/**
 * `outcome.json`: the run's progress, rewritten at every step boundary, and
 * finally its envelope. `running` with a supervisor that no longer exists
 * means the run was killed before it could record an outcome.
 */
export const runOutcomeSchema = z.looseObject({
  version: z.literal(1),
  runId: z.string(),
  command: z.string(),
  operation: z.string(),
  state: z.enum(['running', 'finished', 'interrupted']),
  pid: z.number().int(),
  startedAt: z.string(),
  updatedAt: z.string(),
  currentStep: z.string().optional(),
  steps: z.array(stepRecordSchema.loose()),
  envelope: z.looseObject(outcomeFields).optional(),
});
export type RunState = RunOutcome['state'];
export type RunOutcome = z.infer<typeof runOutcomeSchema>;

export type RunProgress = Readonly<{
  /** Records the steps so far; `currentStep` is the one that started and has not finished. */
  update(steps: readonly StepRecord[], currentStep?: string): void;
  /** Records the final envelope; `interrupted` when a stop signal ended the run. */
  finish(envelope: Envelope, interrupted: boolean): Effect.Effect<void>;
}>;

/**
 * Serializes writes so a later record never loses a rename race to an
 * earlier one. A failed progress write is logged, never fatal: the stdout
 * envelope stays the authoritative result of the invocation.
 */
export function createRunProgress(
  run: RunDirectory,
  base: Readonly<{ command: string; operation: string; startedAt: string }>,
  now: () => Date,
): RunProgress {
  const path = join(run.path, OUTCOME_FILE);
  let last: Fiber.Fiber<void> | undefined;
  const write = (record: Pick<RunOutcome, 'state' | 'steps' | 'currentStep' | 'envelope'>): Fiber.Fiber<void> => {
    const value: RunOutcome = {
      version: 1,
      runId: run.id,
      ...base,
      pid: process.pid,
      updatedAt: now().toISOString(),
      ...record,
    };
    const previous = last;
    last = fork(Effect.gen(function* () {
      if (previous) yield* Fiber.await(previous);
      yield* failWithRecordedDefects(writeJsonAtomically(path, value)).pipe(Effect.catch((error) => Effect.sync(() => {
        const line = `[cli] could not record ${OUTCOME_FILE}: ${formatCliFailure(error, 'unknown error')}\n`;
        if (run.log.writableEnded) process.stderr.write(line);
        else run.log.write(line);
      })));
    }));
    return last;
  };
  write({ state: 'running', steps: [] });
  return {
    update(steps, currentStep) {
      write({ state: 'running', steps: [...steps], ...(currentStep ? { currentStep } : {}) });
    },
    finish(envelope, interrupted) {
      return Fiber.join(write({ state: interrupted ? 'interrupted' : 'finished', steps: [...envelope.steps], envelope }));
    },
  };
}

/** Whether a process with this id still exists. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** The state a reader should report: a `running` record whose supervisor is gone was interrupted. */
export function effectiveRunState(outcome: RunOutcome): RunState {
  return outcome.state === 'running' && !alive(outcome.pid) ? 'interrupted' : outcome.state;
}
