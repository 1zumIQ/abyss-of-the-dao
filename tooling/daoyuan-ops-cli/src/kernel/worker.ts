import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';

import * as Clock from 'effect/Clock';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';

import { formatCliFailure } from '@daoyuan/cli/failure';
import {
  formatJsonArtifact,
  type ArtifactWriter,
  type OperationReference,
  type OperationResult,
  type OperationStatus,
  type StepRecorder,
} from '@daoyuan/cli/operation';
import { runPromise } from '@daoyuan/effect-kit/run';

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

/** Run artifacts under the run directory, reported relative to the repository. */
function artifactWriter(runDirectory: string, repositoryRoot: string): ArtifactWriter {
  const write = async (name: string, content: string | Uint8Array) => {
    const path = join(runDirectory, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
    return relative(repositoryRoot, path);
  };
  return {
    path: (name) => join(runDirectory, name),
    write,
    writeJson: (name, value) => write(name, formatJsonArtifact(value)),
  };
}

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

function send(message: WorkerMessage): Promise<void> {
  return new Promise((resolvePromise) => {
    if (!process.send) {
      resolvePromise();
      return;
    }
    process.send(message, () => resolvePromise());
  });
}

function createSteps(): StepRecorder {
  return {
    async run(name, step, options) {
      await send({ type: 'step-start', name });
      const started = performance.now();
      try {
        const value = await step();
        await send({ type: 'step', record: { name, status: 'passed', durationMs: Math.round(performance.now() - started) } });
        return value;
      } catch (error) {
        const outcome = outcomeOf(error);
        await send({
          type: 'step',
          record: { name, status: outcome.status, durationMs: Math.round(performance.now() - started), detail: outcome.message },
          ...(outcome.debug ?? options?.debug ? { debug: outcome.debug ?? options?.debug } : {}),
        });
        throw error;
      }
    },
    skip(name, detail) {
      void send({ type: 'step', record: { name, status: 'skipped', durationMs: 0, detail } });
    },
  };
}

/** The capability's subject, read from the declaration inside its own workspace. */
async function resolveSubject(repositoryRoot: string, reference: SubjectReference): Promise<CapabilityContext['subject']> {
  if (reference.kind === 'cli') return {};
  const declaration = await importDeclaration(repositoryRoot, reference.workspace);
  if (reference.kind === 'provision') {
    const lazy = declaration.provides?.[reference.provision as keyof NonNullable<typeof declaration.provides>];
    if (!lazy) throw new Error(`${reference.workspace} does not provide ${reference.provision}`);
    return { provision: await lazy.load() } as CapabilityContext['subject'];
  }
  if (reference.kind === 'worker') {
    if (declaration.worker?.name !== reference.name) throw new Error(`${reference.workspace} does not declare Worker ${reference.name}`);
    return { name: reference.name, worker: declaration.worker } as CapabilityContext['subject'];
  }
  const ruleset = declaration.waf?.rulesets[reference.name];
  if (!declaration.waf || !ruleset) throw new Error(`${reference.workspace} does not declare ruleset ${reference.name}`);
  return { name: reference.name, ruleset, packageFilter: declaration.waf.packageFilter } as CapabilityContext['subject'];
}

async function loadOperation(start: OperationProbe): Promise<Operation> {
  const module = await import(start.implementation) as { default?: Operation };
  const operation = module.default;
  if (!operation || operation.id !== start.operationId) {
    throw new Error(`${start.implementation} does not implement ${start.operationId}`);
  }
  // A stale or hand-edited contract copy must not run under the registered flags.
  if (
    JSON.stringify(inputJsonSchema(operation.input)) !== start.contract.inputSchema
    || operation.mutating !== start.contract.mutating
  ) {
    throw new Error(`${start.operationId} differs from its registered contract`);
  }
  return operation;
}

/**
 * Runs the operation with a signal that aborts at the deadline. The signal is
 * the operation's cancellation token for the platform APIs it calls; aborting
 * it does not abandon the operation, which still reports its own result.
 */
const execute = Effect.fn('ops-cli.worker.execute')(function* (start: WorkerStart) {
  const operation = yield* Effect.tryPromise({ try: () => loadOperation(start), catch: (cause) => cause });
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
  const context: CapabilityContext = {
    runId: start.runId,
    log: {
      info: (message) => { void send({ type: 'log', level: 'info', message }); },
      warn: (message) => { void send({ type: 'log', level: 'warn', message }); },
      error: (message) => { void send({ type: 'log', level: 'error', message }); },
    },
    steps: createSteps(),
    artifacts: artifactWriter(start.runDirectory, start.repositoryRoot),
    signal: controller.signal,
    repositoryRoot: start.repositoryRoot,
    workspaceRoot: process.cwd(),
    environment: process.env,
    ...(start.secretInput === undefined ? {} : { secretInput: start.secretInput }),
    subject: yield* Effect.tryPromise({ try: () => resolveSubject(start.repositoryRoot, start.subject), catch: (cause) => cause }),
  };
  const result: OperationResult = yield* Effect.tryPromise({ try: () => operation.run(operation.input.parse(start.input), context), catch: (cause) => cause });
  return { type: 'result', result, ...(process.exitCode ? { exitCode: Number(process.exitCode) } : {}) } satisfies WorkerMessage;
}, Effect.scoped);

// A supervisor that dies without stopping the group must not leave a write running unobserved.
process.once('disconnect', () => process.exit(1));

async function handleStart(start: WorkerStart | ProbeBatch): Promise<void> {
  if (start.type === 'probe') {
    for (const probe of start.operations) {
      let result: OperationResult = { status: 'passed' };
      try {
        await loadOperation(probe);
      } catch (error) {
        const outcome = outcomeOf(error);
        result = { status: outcome.status, reason: outcome.message };
      }
      await send({ type: 'probe-result', operationId: probe.operationId, result });
    }
    process.exit(0);
  }
  await runPromise(execute(start))
    .catch((error: unknown): WorkerMessage => {
      const outcome = outcomeOf(error);
      return {
        type: 'result',
        result: { status: outcome.status, reason: outcome.message },
        missing: outcome.missing,
        ...(outcome.debug ? { debug: outcome.debug } : {}),
      };
    })
    .then(async (message) => {
      await send(message);
      process.exit(0);
    });
}

process.once('message', (start: WorkerStart | ProbeBatch) => { void handleStart(start); });
