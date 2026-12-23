import * as Clock from 'effect/Clock';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';

import { createArtifactWriter } from '@daoyuan/cli/artifact-writer';
import { cliDefectStack, formatCliFailure } from '@daoyuan/cli/failure';
import type {
  OperationReference,
  OperationResult,
  OperationStatus,
  StepRecorder,
} from '@daoyuan/cli/operation';
import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { portStep } from '@daoyuan/effect-kit/ports';
import { fork, runPromise } from '@daoyuan/effect-kit/run';

import type { SubjectReference } from './declarations';
import { importDeclaration } from './declarations';
import { inputJsonSchema } from './flags';
import type { CapabilityContext, Operation } from './operation';
import type { OperationProbe, ProbeBatch, WorkerMessage, WorkerStart } from './protocol';

/**
 * The abort reason an operation's signal carries once its deadline passes.
 * The operation decides how to end; the supervisor kills the worker after a
 * grace period if it does not.
 */
class OperationDeadlineExceeded extends Data.TaggedError('OperationDeadlineExceeded')<{
  readonly waitedFor: string;
  readonly deadline: number;
  readonly message: string;
}> {}

/**
 * Operation worker entry. The supervisor forks it inside the target's
 * workspace with stdin closed and stdout/stderr piped to the run log, so
 * whatever the operation's module graph prints never reaches the envelope.
 */
type Outcome = Readonly<{
  status: Exclude<OperationStatus, 'passed'>;
  message: string;
  missing: readonly string[];
  debug?: OperationReference;
}>;

/** Reads an outcome error structurally; module instances may differ across workspaces. */
function outcomeOf(error: unknown): Outcome {
  const candidate = error as { name?: unknown; status?: unknown; missing?: unknown; debug?: unknown };
  const status = candidate?.name === 'OperationOutcomeError'
    && (candidate.status === 'failed' || candidate.status === 'blocked' || candidate.status === 'manual_required')
    ? candidate.status
    : 'failed';
  return {
    status,
    message: formatCliFailure(error, 'Operation failed'),
    missing: Array.isArray(candidate?.missing) ? candidate.missing.map(String) : [],
    ...(candidate?.debug ? { debug: candidate.debug as OperationReference } : {}),
  };
}

/** Reports to the supervisor; a worker started without IPC (a direct run) reports nowhere. */
function send(message: WorkerMessage): Effect.Effect<void> {
  return Effect.callback<void>((resume) => {
    if (!process.send) {
      resume(Effect.void);
      return;
    }
    process.send(message, () => resume(Effect.void));
  });
}

/** Sends a report the caller does not wait for (a log line, a skipped step). */
function post(message: WorkerMessage): void {
  fork(send(message));
}

const recordStep = Effect.fn('ops-cli.worker.step')(function* <A>(
  name: string,
  body: Effect.Effect<A, unknown>,
  options: Readonly<{ debug?: OperationReference }> | undefined,
) {
  yield* send({ type: 'step-start', name });
  const started = performance.now();
  const durationMs = () => Math.round(performance.now() - started);
  const value = yield* body.pipe(Effect.tapError((error) => {
    const outcome = outcomeOf(error);
    return send({
      type: 'step',
      record: { name, status: outcome.status, durationMs: durationMs(), detail: outcome.message },
      ...(outcome.debug ?? options?.debug ? { debug: outcome.debug ?? options?.debug } : {}),
    });
  }));
  yield* send({ type: 'step', record: { name, status: 'passed', durationMs: durationMs() } });
  return value;
});

function createSteps(): StepRecorder {
  return {
    run: (name, body, options) => runPromise(recordStep(name, portStep(body), options)),
    skip(name, detail) {
      post({ type: 'step', record: { name, status: 'skipped', durationMs: 0, detail } });
    },
  };
}

/** The capability's subject, read from the declaration inside its own workspace. */
const resolveSubject = Effect.fn('ops-cli.worker.resolve-subject')(function* (repositoryRoot: string, reference: SubjectReference) {
  if (reference.kind === 'cli') return {} as CapabilityContext['subject'];
  const declaration = yield* importDeclaration(repositoryRoot, reference.workspace);
  if (reference.kind === 'provision') {
    const lazy = declaration.provides?.[reference.provision];
    if (!lazy) return yield* Effect.fail(new Error(`${reference.workspace} does not provide ${reference.provision}`));
    return { provision: yield* portStep((): Promise<unknown> => lazy.load()) } as CapabilityContext['subject'];
  }
  if (reference.kind === 'worker') {
    if (declaration.worker?.name !== reference.name) {
      return yield* Effect.fail(new Error(`${reference.workspace} does not declare Worker ${reference.name}`));
    }
    return { name: reference.name, worker: declaration.worker } as CapabilityContext['subject'];
  }
  const ruleset = declaration.waf?.rulesets[reference.name];
  if (!declaration.waf || !ruleset) return yield* Effect.fail(new Error(`${reference.workspace} does not declare ruleset ${reference.name}`));
  return { name: reference.name, ruleset, packageFilter: declaration.waf.packageFilter } as CapabilityContext['subject'];
});

const loadOperation = Effect.fn('ops-cli.worker.load-operation')(function* (start: OperationProbe) {
  const module = (yield* portStep(() => import(start.implementation))) as { default?: Operation };
  const operation = module.default;
  if (!operation || operation.id !== start.operationId) {
    return yield* Effect.fail(new Error(`${start.implementation} does not implement ${start.operationId}`));
  }
  // A stale or hand-edited contract copy must not run under the registered flags.
  if (
    JSON.stringify(inputJsonSchema(operation.input)) !== start.contract.inputSchema
    || operation.mutating !== start.contract.mutating
  ) {
    return yield* Effect.fail(new Error(`${start.operationId} differs from its registered contract`));
  }
  return operation;
});

/**
 * Runs the operation with a signal that aborts at the deadline. The signal is
 * the operation's cancellation token for the platform APIs it calls; aborting
 * it does not abandon the operation, which still reports its own result.
 */
const execute = Effect.fn('ops-cli.worker.execute')(function* (start: WorkerStart) {
  const operation = yield* loadOperation(start);
  const controller = new AbortController();
  if (start.deadline !== undefined) {
    const deadline = start.deadline;
    const remaining = Math.max(0, deadline - (yield* Clock.currentTimeMillis));
    yield* Effect.forkScoped(Effect.sleep(remaining).pipe(Effect.andThen(Effect.sync(() => {
      controller.abort(new OperationDeadlineExceeded({
        waitedFor: start.operationId,
        deadline,
        message: 'Operation deadline exceeded',
      }));
    }))));
  }
  // The supervisor sets this for this worker's own tsx loader; a command an operation runs resolves its own tsconfig.
  const { TSX_TSCONFIG_PATH: _loaderTsconfig, ...environment } = process.env;
  const context: CapabilityContext = {
    runId: start.runId,
    log: {
      info: (message) => { post({ type: 'log', level: 'info', message }); },
      warn: (message) => { post({ type: 'log', level: 'warn', message }); },
      error: (message) => { post({ type: 'log', level: 'error', message }); },
    },
    steps: createSteps(),
    artifacts: createArtifactWriter(start.runDirectory, start.repositoryRoot),
    signal: controller.signal,
    repositoryRoot: start.repositoryRoot,
    workspaceRoot: process.cwd(),
    environment,
    ...(start.secretInput === undefined ? {} : { secretInput: start.secretInput }),
    subject: yield* resolveSubject(start.repositoryRoot, start.subject),
  };
  const result: OperationResult = yield* Effect.suspend(() => operation.run(operation.input.parse(start.input), context));
  return { type: 'result', result, ...(process.exitCode ? { exitCode: Number(process.exitCode) } : {}) } satisfies WorkerMessage;
}, Effect.scoped);

// A supervisor that dies without stopping the group must not leave a write running unobserved.
process.once('disconnect', () => process.exit(1));

/** Reports a failed operation (or a CLI failure around it) as its result; the run log also gets a bug's stack. */
function failedResult(error: unknown): WorkerMessage {
  const stack = cliDefectStack(error);
  if (stack !== null) post({ type: 'log', level: 'error', message: stack });
  const outcome = outcomeOf(error);
  return {
    type: 'result',
    result: { status: outcome.status, reason: outcome.message },
    missing: outcome.missing,
    ...(outcome.debug ? { debug: outcome.debug } : {}),
  };
}

const probe = Effect.fn('ops-cli.worker.probe')(function* (batch: ProbeBatch) {
  for (const operation of batch.operations) {
    // One implementation that throws while it loads is its own result; the others are still probed.
    const loaded = yield* Effect.result(failWithRecordedDefects(loadOperation(operation)));
    const result: OperationResult = Result.isSuccess(loaded)
      ? { status: 'passed' }
      : { status: outcomeOf(loaded.failure).status, reason: outcomeOf(loaded.failure).message };
    yield* send({ type: 'probe-result', operationId: operation.operationId, result });
  }
});

const handleStart = Effect.fn('ops-cli.worker.handle-start')(function* (start: WorkerStart | ProbeBatch) {
  if (start.type === 'probe') {
    yield* probe(start);
  } else {
    // Whatever an operation raises is its result: the supervisor still prints one envelope.
    const message = yield* failWithRecordedDefects(execute(start)).pipe(
      Effect.catch((error) => Effect.sync(() => failedResult(error))),
    );
    yield* send(message);
  }
  yield* Effect.sync(() => process.exit(0));
});

process.once('message', (start: WorkerStart | ProbeBatch) => { fork(handleStart(start)); });
