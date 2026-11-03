import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';

import { formatCliFailure } from '@daoyuan/cli/failure';
import type {
  Operation,
  OperationContext,
  OperationReference,
  OperationResult,
  OperationStatus,
  StepRecorder,
} from '@daoyuan/cli/operation';

import { inputJsonSchema } from './flags';
import type { WorkerMessage, WorkerStart } from './protocol';

/**
 * Operation worker entry. The supervisor forks it inside the operation's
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

async function execute(start: WorkerStart): Promise<WorkerMessage> {
  const module = await import(start.implementation) as { default?: Operation };
  const operation = module.default;
  if (!operation || operation.id !== start.operationId) {
    throw new Error(`${start.implementation} does not implement ${start.operationId}`);
  }
  if (start.probe) {
    const matches = JSON.stringify(inputJsonSchema(operation.input)) === start.probe.inputSchema
      && operation.mutating === start.probe.mutating;
    return {
      type: 'result',
      result: matches ? { status: 'passed' } : { status: 'failed', reason: `${start.operationId} differs from its registered contract` },
    };
  }
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(new Error('Operation deadline exceeded')), start.timeoutMs);
  deadline.unref();
  const context: OperationContext = {
    log: {
      info: (message) => console.info(message),
      warn: (message) => console.warn(message),
      error: (message) => console.error(message),
    },
    steps: createSteps(),
    artifacts: {
      path: (name) => join(start.runDirectory, name),
      async write(name, content) {
        const path = join(start.runDirectory, name);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, content);
        return relative(start.repositoryRoot, path);
      },
    },
    signal: controller.signal,
    repositoryRoot: start.repositoryRoot,
    workspaceRoot: process.cwd(),
    environment: process.env,
    ...(start.secretInput === undefined ? {} : { secretInput: start.secretInput }),
  };
  const result: OperationResult = await operation.run(operation.input.parse(start.input), context);
  clearTimeout(deadline);
  return { type: 'result', result, ...(process.exitCode ? { exitCode: Number(process.exitCode) } : {}) };
}

process.once('message', (start: WorkerStart) => {
  void execute(start)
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
});
