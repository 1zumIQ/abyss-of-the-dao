import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import * as Effect from 'effect/Effect';

import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

import { createArtifactWriter } from '@daoyuan/cli/artifact-writer';
import type { OperationContext, OperationReference, StepRecord } from '@daoyuan/cli/operation';

/**
 * An in-memory operation context for owner unit tests: steps, logs and
 * artifacts are recorded instead of reported to a CLI supervisor.
 */
export type TestOperationContext = Readonly<{
  context: OperationContext;
  steps: StepRecord[];
  /** The debug reference of each step that declared one, by step name. */
  debug: Record<string, OperationReference>;
  logs: string[];
}>;

type TestOperationContextOptions = Readonly<{
  environment?: Readonly<Record<string, string | undefined>>;
  workspaceRoot?: string;
  repositoryRoot?: string;
  secretInput?: string;
}>;

export const createTestOperationContext: (options?: TestOperationContextOptions) => Promise<TestOperationContext> = promiseFunction(
  Effect.fn('cli.operation-testing.create-context')(function* (options: TestOperationContextOptions = {}) {
    const runDirectory = yield* portStep(() => mkdtemp(join(tmpdir(), 'daoyuan-operation-')));
    const repositoryRoot = options.repositoryRoot ?? runDirectory;
    const steps: StepRecord[] = [];
    const debug: Record<string, OperationReference> = {};
    const logs: string[] = [];
    const context: OperationContext = {
      runId: basename(runDirectory),
      log: {
        info: (message) => logs.push(message),
        warn: (message) => logs.push(message),
        error: (message) => logs.push(message),
      },
      steps: {
        run(name, step, options) {
          if (options?.debug) debug[name] = options.debug;
          return runPromise(portStep(step).pipe(Effect.tapError((error) => Effect.sync(() => {
            const status = (error as { status?: StepRecord['status'] }).status ?? 'failed';
            steps.push({ name, status, durationMs: 0, detail: (error as Error).message });
          })), Effect.tap(() => Effect.sync(() => {
            steps.push({ name, status: 'passed', durationMs: 0 });
          }))));
        },
        skip(name, detail) {
          steps.push({ name, status: 'skipped', durationMs: 0, detail });
        },
      },
      artifacts: createArtifactWriter(runDirectory, repositoryRoot),
      signal: new AbortController().signal,
      repositoryRoot,
      workspaceRoot: options.workspaceRoot ?? repositoryRoot,
      environment: options.environment ?? {},
      ...(options.secretInput === undefined ? {} : { secretInput: options.secretInput }),
    };
    const testContext: TestOperationContext = { context, steps, debug, logs };
    return testContext;
  }),
);
