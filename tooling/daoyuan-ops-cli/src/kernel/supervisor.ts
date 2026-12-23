import { fork } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { constants, tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { finished } from 'node:stream/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';

import { redactCliText, safeFailureCode, SYSTEM_ERROR_CODE } from '@daoyuan/cli/failure';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import type { OperationReference, OperationResult, OperationStatus, StepRecord } from '@daoyuan/cli/operation';

import type { LoadedDeclaration, RunTarget } from './declarations';
import { CLI_WORKSPACE, loadDeclarations, resolveTargets } from './declarations';
import { commandHelp, commandList, commandSchema } from './describe';
import type { Envelope } from './envelope';
import { exitCodeFor } from './envelope';
import { inputJsonSchema, parseFlags, renderCommandLine, renderReference } from './flags';
import type { OperationContract } from './operation';
import { implementationModule } from './operation';
import type { ProbeBatch, WorkerMessage, WorkerStart } from './protocol';
import type { CommandDefinition, CommandRegistry } from './registry';
import { commandName, commandsUnder, resolveCommand } from './registry';
import type { RunDirectory } from './run-directory';
import { createRunDirectory, OUTCOME_FILE, redactingLines } from './run-directory';
import type { RunProgress } from './run-outcome';
import { createRunProgress } from './run-outcome';
import { readSecretStdin } from './stdin';
import { relayStopSignals, STOP_SIGNALS } from './stop-signals';

/**
 * Resolves argv to a command, answers `--help` and `schema` from contracts,
 * and runs everything else in operation workers, one per target, turning
 * their messages into exactly one envelope. Never throws for operation or
 * usage failures.
 */
export type CliOptions = Readonly<{
  registry: CommandRegistry;
  repositoryRoot: string;
  environment: Readonly<Record<string, string | undefined>>;
  stdin: NodeJS.ReadableStream & { isTTY?: boolean };
  now?: () => Date;
  /** Declarations; every declaring workspace's `daoyuan.config.ts` is read when absent. */
  declarations?: readonly LoadedDeclaration[];
  /** Absolute implementation module of a contract; tests point fixtures elsewhere. */
  moduleOf?: (contract: OperationContract) => string;
  /** Runs the supervisor's timers; tests pass a virtual clock. */
  runner?: EffectRunner;
}>;

const KILL_GRACE_MS = 5_000;
const LOG_DRAIN_MS = 2_000;
const PROBE_TIMEOUT_MS = 60_000;
const WORKER_ENTRY = fileURLToPath(new URL('./worker.ts', import.meta.url));
const TSX_LOADER = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;

type Clock = Readonly<{ startedAt: string; elapsed: () => number }>;

function startClock(now: () => Date): Clock {
  const started = now();
  return { startedAt: started.toISOString(), elapsed: () => now().getTime() - started.getTime() };
}

function passed(command: string, clock: Clock, data: unknown): Envelope {
  return { command, status: 'passed', startedAt: clock.startedAt, durationMs: clock.elapsed(), steps: [], data };
}

function usageFailure(
  command: string,
  clock: Clock,
  reason: string,
  options: Readonly<{ missing?: readonly string[]; debugCommand?: string }> = {},
): Envelope {
  return {
    command,
    status: 'failed',
    startedAt: clock.startedAt,
    durationMs: clock.elapsed(),
    steps: [{ name: 'parse-arguments', status: 'failed', durationMs: 0, detail: reason }],
    failedStep: 'parse-arguments',
    reason,
    debugCommand: options.debugCommand ?? 'daoyuan schema',
    ...(options.missing?.length ? { missing: options.missing } : {}),
  };
}

function positional(tokens: readonly string[]): string[] {
  const end = tokens.findIndex((token) => token.startsWith('-'));
  return [...(end === -1 ? tokens : tokens.slice(0, end))];
}

function describeSchema(registry: CommandRegistry, tokens: readonly string[], clock: Clock): Envelope {
  const path = positional(tokens);
  const exact = registry.find((command) => command.path.join(' ') === path.join(' '));
  if (exact) return passed('daoyuan schema', clock, commandSchema(exact));
  const below = commandsUnder(registry, path);
  if (below.length > 0) return passed('daoyuan schema', clock, { commands: commandList(below) });
  return usageFailure('daoyuan schema', clock, `Unknown command ${commandName(path)}`);
}

/** A streaming command's end: the code to exit with, or the stop signal to re-raise. */
export type StreamedRun = Readonly<{ streamed: true; exitCode: number; signal?: NodeJS.Signals }>;

/**
 * Ends the CLI as its streaming command ended: with the stop signal it saw,
 * re-raised without listeners so the default action applies, or its exit code.
 */
export function exitStreamed(run: StreamedRun): never {
  if (run.signal) {
    process.removeAllListeners(run.signal);
    process.kill(process.pid, run.signal);
    // Unreachable once the signal's default action ends the process; the shell's code otherwise.
    process.exit(128 + constants.signals[run.signal]);
  }
  process.exit(run.exitCode);
}

/** Runs one invocation to its envelope, or to a streaming command's end; `options.runner` swaps the clock in tests. */
export function runCli(argv: readonly string[], options: CliOptions): Promise<Envelope | StreamedRun> {
  return runPromise(cli(argv, options), options.runner === undefined ? {} : { runner: options.runner });
}

export const cli = Effect.fn('ops-cli.cli')(function* (argv: readonly string[], options: CliOptions): Effect.fn.Return<Envelope | StreamedRun, unknown> {
  const now = options.now ?? (() => new Date());
  const clock = startClock(now);
  const tokens = argv.filter((token) => token !== '--json');
  const help = tokens.includes('--help') || tokens.includes('-h');

  if (tokens[0] === 'schema') return describeSchema(options.registry, tokens.slice(1), clock);

  const command = resolveCommand(options.registry, tokens);
  if (!command) {
    const path = positional(tokens);
    const below = commandsUnder(options.registry, path);
    if (below.length > 0 && (help || path.length === tokens.length)) {
      return passed(commandName(path), clock, { commands: commandList(below) });
    }
    return usageFailure(commandName(path), clock, `Unknown command ${commandName(path)}`);
  }

  const name = commandName(command.path);
  const schemaCommand = `daoyuan schema ${command.path.join(' ')}`;
  if (help) return passed(name, clock, commandHelp(command));

  const parsed = parseFlags(tokens.slice(command.path.length), command.contract.input);
  if (!parsed.ok) {
    return usageFailure(name, clock, parsed.issues.map((issue) => `${issue.flag}: ${issue.message}`).join('; '), {
      missing: parsed.issues.map((issue) => issue.flag),
      debugCommand: schemaCommand,
    });
  }

  if (command.contract.execution === 'stream') return yield* streamRun(command.contract, parsed.input, { ...options, now });

  let secretInput: string | undefined;
  if (command.contract.stdin === 'secret') {
    const read = yield* Effect.result(readSecretStdin(options.stdin, { maxBytes: 8192, timeoutMs: 5_000 }));
    if (Result.isFailure(read)) {
      return usageFailure(name, clock, (read.failure as Error).message, { missing: ['stdin'], debugCommand: schemaCommand });
    }
    secretInput = read.success;
  }

  const declarations = command.contract.runsIn.kind === 'cli'
    ? []
    : options.declarations ?? (yield* loadDeclarations(options.repositoryRoot));
  const resolution = resolveTargets(command.contract, parsed.input, declarations);
  if (!resolution.ok) {
    return {
      command: name,
      status: 'failed',
      startedAt: clock.startedAt,
      durationMs: clock.elapsed(),
      steps: [{ name: 'resolve-targets', status: 'failed', durationMs: 0, detail: resolution.reason }],
      failedStep: 'resolve-targets',
      reason: resolution.reason,
      debugCommand: schemaCommand,
    };
  }

  return yield* superviseRun(command, parsed.input, resolution, {
    ...options,
    now,
    clock,
    secretInput,
    timeoutMs: command.contract.timeoutMs,
  });
});

type SupervisorOptions = Readonly<{
  repositoryRoot: string;
  environment: Readonly<Record<string, string | undefined>>;
  moduleOf?: (contract: OperationContract) => string;
  runner?: EffectRunner;
}>;

/** Runs the worker inside the target's workspace, so its tsconfig paths and import conditions apply. */
function workerForkOptions(target: RunTarget, options: SupervisorOptions) {
  const workspaceRoot = resolve(options.repositoryRoot, target.workspace);
  const tsconfig = join(workspaceRoot, 'tsconfig.json');
  return {
    cwd: workspaceRoot,
    env: { ...options.environment, ...(existsSync(tsconfig) ? { TSX_TSCONFIG_PATH: tsconfig } : {}) },
    execArgv: ['--import', TSX_LOADER, ...target.conditions.map((condition) => `--conditions=${condition}`)],
  };
}

/**
 * Forks the operation worker with stdin closed and output piped. The worker
 * leads its own process group for deadline kills.
 */
function forkWorker(target: RunTarget, options: SupervisorOptions) {
  return fork(WORKER_ENTRY, [], {
    ...workerForkOptions(target, options),
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
}

type WorkerChild = ReturnType<typeof forkWorker>;
type ResultMessage = Extract<WorkerMessage, { type: 'result' }>;

/** Signals the worker's process group; a group that already exited (ESRCH) is what a stop wants. */
function signalProcessGroup(child: WorkerChild, signal: NodeJS.Signals): void {
  try {
    if (child.pid !== undefined) process.kill(-child.pid, signal);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') {
      process.stderr.write(`[warn] Could not send ${signal} to operation worker ${child.pid}: ${redactCliText((error as Error).message)}\n`);
    }
  }
}

function killProcessGroup(child: WorkerChild): void {
  signalProcessGroup(child, 'SIGKILL');
}

function hasExited(child: WorkerChild): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

/** Resolves once `child` has exited, or at once when it already has. */
const workerExit = (child: WorkerChild) => Effect.callback<void>((resume) => {
  if (hasExited(child)) {
    resume(Effect.void);
    return;
  }
  const onExit = () => { resume(Effect.void); };
  child.once('exit', onExit);
  return Effect.sync(() => { child.off('exit', onExit); });
});

/**
 * A forked worker as a resource of the enclosing scope. Releasing it always
 * kills the worker's process group, so descendants that outlive the worker
 * cannot hold the log pipes open. With `graceMs`, a worker still running at
 * release (its supervising fiber was interrupted) is asked to stop with
 * SIGTERM first and killed when it has not exited within that time; without
 * it, as for probes, the kill is immediate. No path leaves a worker or its
 * timer behind.
 */
const scopedWorker = (spawn: () => WorkerChild, options: Readonly<{ graceMs?: number }> = {}) => Effect.acquireRelease(
  Effect.sync(spawn),
  (child) => (hasExited(child) || options.graceMs === undefined
    ? Effect.void
    : Effect.sync(() => { signalProcessGroup(child, 'SIGTERM'); }).pipe(
      Effect.andThen(workerExit(child).pipe(Effect.timeoutOrElse({ duration: options.graceMs, orElse: () => Effect.void }))),
    )).pipe(Effect.ensuring(Effect.sync(() => { killProcessGroup(child); }))),
);

/** Runs `effect` with a handler for every stop signal, removed when it ends. */
const whileStopSignals = <A, E>(onSignal: () => void, effect: Effect.Effect<A, E>) => Effect.acquireUseRelease(
  Effect.sync(() => { for (const signal of STOP_SIGNALS) process.once(signal, onSignal); }),
  () => effect,
  () => Effect.sync(() => { for (const signal of STOP_SIGNALS) process.off(signal, onSignal); }),
);

/**
 * Starts the worker and settles once it has exited and its IPC channel has
 * drained, so a result sent just before `process.exit` is never lost. `exit`
 * says how the process ended.
 */
const runWorker = (
  child: WorkerChild,
  start: () => WorkerStart | ProbeBatch,
  onMessage: (message: WorkerMessage) => void,
) => Effect.callback<Readonly<{ exit: string; result?: ResultMessage }>>((resume) => {
  let result: ResultMessage | undefined;
  let exit: string | undefined;
  let drained = false;
  const settle = () => {
    if (exit !== undefined && drained) resume(Effect.succeed({ exit, ...(result ? { result } : {}) }));
  };
  const onWorkerMessage = (message: WorkerMessage) => {
    if (message.type === 'result') result = message;
    onMessage(message);
  };
  const onDisconnect = () => {
    drained = true;
    settle();
  };
  const onError = (error: Error) => {
    exit ??= `failed (${safeFailureCode(error, SYSTEM_ERROR_CODE, error.name)})`;
    drained = true;
    settle();
  };
  const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
    exit = signal === null ? `exited with code ${code}` : `was terminated by ${signal}`;
    if (!child.connected) drained = true;
    settle();
  };
  child.on('message', onWorkerMessage);
  child.once('disconnect', onDisconnect);
  child.once('error', onError);
  child.once('exit', onExit);
  child.send(start());
  return Effect.sync(() => {
    child.off('message', onWorkerMessage);
    child.off('disconnect', onDisconnect);
    child.off('error', onError);
    child.off('exit', onExit);
  });
});

/** The result of a worker that ended without sending one. */
function unreported(exit: string): OperationResult {
  return { status: 'failed', reason: `Operation worker ${exit} before reporting a result` };
}

/** Runs `effect` after `duration` in the enclosing scope; closing the scope cancels it. */
const armTimer = (duration: number, effect: Effect.Effect<void>) => Effect.forkScoped(
  Effect.sleep(duration).pipe(Effect.andThen(effect)),
  // The timer is pending before the caller's next step, such as starting the worker.
  { startImmediately: true },
);

/** The implementing module of a contract. */
function implementationUrl(contract: OperationContract, options: SupervisorOptions): string {
  return pathToFileURL(options.moduleOf?.(contract) ?? resolve(options.repositoryRoot, implementationModule(contract.id))).href;
}

/** What the worker compares an implementation against. */
function registeredContract(contract: OperationContract): WorkerStart['contract'] {
  return { inputSchema: JSON.stringify(inputJsonSchema(contract.input)), mutating: contract.mutating };
}

const CLI_TARGET: RunTarget = { workspace: CLI_WORKSPACE, conditions: [], subject: { kind: 'cli' } };

export const probeOperations = Effect.fn('ops-cli.probe-operations')(function* (
  contracts: readonly OperationContract[],
  options: SupervisorOptions,
) {
  const groups = new Map<string, { conditions: readonly string[]; contracts: OperationContract[] }>();
  for (const contract of contracts) {
    const conditions = contract.runsIn.kind === 'cli' ? contract.runsIn.conditions ?? [] : [];
    const key = JSON.stringify(conditions);
    const group = groups.get(key) ?? { conditions, contracts: [] };
    group.contracts.push(contract);
    groups.set(key, group);
  }
  const results = new Map<string, OperationResult>();
  for (const group of groups.values()) {
    const operations = group.contracts.map((contract) => ({
      operationId: contract.id,
      implementation: implementationUrl(contract, options),
      contract: registeredContract(contract),
    }));
    yield* Effect.scoped(Effect.gen(function* () {
      const child = yield* scopedWorker(() => forkWorker({ ...CLI_TARGET, conditions: group.conditions }, options));
      child.stdout!.resume();
      child.stderr!.resume();
      yield* armTimer(PROBE_TIMEOUT_MS, Effect.sync(() => { killProcessGroup(child); }));
      const { exit } = yield* runWorker(child, () => ({ type: 'probe', operations }), (message) => {
        if (message.type === 'probe-result') results.set(message.operationId, message.result);
      });
      for (const { operationId } of operations) {
        if (!results.has(operationId)) results.set(operationId, unreported(exit));
      }
    }));
  }
  return results;
});

export function probeOperation(contract: OperationContract, options: SupervisorOptions): Effect.Effect<OperationResult, unknown> {
  return probeOperations([contract], options).pipe(Effect.map((results) => results.get(contract.id)!));
}

type TargetRun = Readonly<{
  result: OperationResult;
  steps: readonly StepRecord[];
  debug?: OperationReference;
  missing?: readonly string[];
  /** A stop signal ended the run. */
  interrupted?: true;
}>;

/**
 * Runs one target's worker to completion, its output appended to the run log.
 * The worker aborts its own signal at the deadline; the supervisor kills its
 * process group `KILL_GRACE_MS` later if it is still running, or at once on a
 * stop signal.
 */
const runTarget = Effect.fn('ops-cli.run-target')(function* (
  contract: OperationContract,
  input: Readonly<Record<string, unknown>>,
  target: RunTarget,
  run: RunDirectory,
  options: SupervisorOptions & Readonly<{ secretInput?: string; timeoutMs: number }>,
  onProgress: (steps: readonly StepRecord[], currentStep?: string) => void,
) {
  const child = yield* scopedWorker(() => forkWorker(target, options), { graceMs: KILL_GRACE_MS });
  const label = target.name ? `${target.name}:` : '';
  const outputs = [child.stdout!.pipe(redactingLines(`${label}stdout`)), child.stderr!.pipe(redactingLines(`${label}stderr`))];
  for (const output of outputs) output.pipe(run.log, { end: false });
  const logged = Promise.all(outputs.map((output) => finished(output)));

  const steps = new Map<string, StepRecord>();
  let stepDebug: OperationReference | undefined;
  let interruption: string | undefined;
  let interrupted = false;
  const stop = (reason: string) => {
    interruption ??= reason;
    killProcessGroup(child);
  };
  const named = (step: StepRecord) => (target.name ? { ...step, name: `${target.name}/${step.name}` } : step);
  let current: string | undefined;
  // The started step is reported as current, not as its placeholder failure.
  const report = () => onProgress(
    [...steps.values()].filter((step) => step.name !== current).map(named),
    current && named({ name: current, status: 'failed', durationMs: 0 }).name,
  );
  const onEvent = (event: WorkerMessage) => {
    if (event.type === 'log') {
      const line = `[${label}${event.level}] ${redactCliText(event.message)}\n`;
      process.stderr.write(line);
      run.log.write(line);
    } else if (event.type === 'step-start') {
      steps.set(event.name, { name: event.name, status: 'failed', durationMs: 0, detail: 'Step did not finish' });
      current = event.name;
      report();
    } else if (event.type === 'step') {
      const { name, status, durationMs, detail } = event.record;
      steps.set(name, event.record);
      if (status !== 'passed') run.log.write(`[${label}cli] step ${name} ${status} after ${durationMs} ms: ${redactCliText(detail ?? 'no detail')}\n`);
      if (current === name) current = undefined;
      report();
      if (event.debug && !stepDebug && event.record.status !== 'passed' && event.record.status !== 'skipped') {
        stepDebug = event.debug;
      }
    }
  };

  // The deadline and the stop signals last exactly as long as the worker runs.
  const { exit, result: message } = yield* Effect.scoped(Effect.gen(function* () {
    const deadline = (yield* Clock.currentTimeMillis) + options.timeoutMs;
    yield* armTimer(options.timeoutMs + KILL_GRACE_MS, Effect.sync(() => { stop(`Deadline of ${options.timeoutMs} ms exceeded`); }));
    return yield* whileStopSignals(() => {
      interrupted = true;
      stop('Interrupted');
    }, runWorker(child, () => ({
      type: 'start',
      implementation: implementationUrl(contract, options),
      operationId: contract.id,
      input,
      repositoryRoot: options.repositoryRoot,
      runId: run.id,
      runDirectory: target.name ? join(run.path, target.name) : run.path,
      deadline,
      subject: target.subject,
      contract: registeredContract(contract),
      ...(options.secretInput === undefined ? {} : { secretInput: options.secretInput }),
    }), onEvent));
  }));
  // Descendants that outlive the worker would hold the log pipes open; one
  // that left the process group is cut off after a short drain.
  killProcessGroup(child);
  yield* Effect.tryPromise({ try: () => logged, catch: (cause) => cause }).pipe(
    // A worker killed at its deadline closes its pipes early, so the drain can end in a premature close; the target's outcome comes from the worker's messages, and this wait only bounds how long its last log lines may take.
    Effect.ignore,
    Effect.timeoutOrElse({ duration: LOG_DRAIN_MS, orElse: () => Effect.void }),
  );
  child.stdout!.destroy();
  child.stderr!.destroy();

  const result: OperationResult = interruption
    ? { status: 'failed', reason: interruption }
    : message
      ? (message.result.status === 'passed' && message.exitCode
        ? { ...message.result, status: 'failed', reason: `Operation set exit code ${message.exitCode}` }
        : message.result)
      : unreported(exit);
  if (result.status !== 'passed') run.log.write(`[${label}cli] operation ${result.status}: ${redactCliText(result.reason ?? 'no reason')}\n`);
  const debug = message?.debug ?? stepDebug;
  return {
    result,
    steps: [...steps.values()].map(named),
    ...(debug ? { debug } : {}),
    ...(interrupted ? { interrupted: true as const } : {}),
    ...(message?.missing?.length ? { missing: message.missing } : {}),
  } satisfies TargetRun;
}, Effect.scoped);

/**
 * Runs a streaming contract in the CLI workspace with the terminal's stdio,
 * in the terminal's process group, so its Ctrl-C reaches the worker and
 * everything it started. No envelope, run directory or deadline; this
 * supervisor never writes to stdout.
 */
const streamRun = Effect.fn('ops-cli.stream-run')(function* (
  contract: OperationContract,
  input: Readonly<Record<string, unknown>>,
  options: CliOptions & Readonly<{ now: () => Date }>,
) {
  const conditions = contract.runsIn.kind === 'cli' ? contract.runsIn.conditions ?? [] : [];
  // Artifacts an operation writes have no run to belong to; they go with the worker.
  const runDirectory = yield* Effect.acquireRelease(
    portStep(() => mkdtemp(join(tmpdir(), 'daoyuan-stream-'))),
    (directory) => portStep(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  );
  const child = fork(WORKER_ENTRY, [], {
    ...workerForkOptions({ ...CLI_TARGET, conditions }, options),
    detached: false,
    stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
  });
  let stopSignal: NodeJS.Signals | undefined;
  yield* Effect.acquireRelease(
    Effect.sync(() => relayStopSignals(child, (signal) => {
      stopSignal ??= signal;
    })),
    (release) => Effect.sync(release),
  );
  {
    const { exit, result } = yield* runWorker(child, () => ({
      type: 'start',
      implementation: implementationUrl(contract, options),
      operationId: contract.id,
      input,
      repositoryRoot: options.repositoryRoot,
      runId: 'stream',
      runDirectory,
      subject: CLI_TARGET.subject,
      contract: registeredContract(contract),
    }), (event) => {
      if (event.type === 'log') process.stderr.write(`[${event.level}] ${redactCliText(event.message)}\n`);
    });
    if (!result && !stopSignal) process.stderr.write(`[error] ${unreported(exit).reason}\n`);
    const streamed: StreamedRun = {
      streamed: true,
      exitCode: result ? exitCodeFor(result.result.status) : 1,
      ...(stopSignal ? { signal: stopSignal } : {}),
    };
    return streamed;
  }
}, Effect.scoped);

function worstStatus(statuses: readonly OperationStatus[]): OperationStatus {
  for (const status of ['failed', 'blocked', 'manual_required'] as const) if (statuses.includes(status)) return status;
  return 'passed';
}

const superviseRun = Effect.fn('ops-cli.supervise-run')(function* (
  command: CommandDefinition,
  input: Readonly<Record<string, unknown>>,
  resolution: Extract<ReturnType<typeof resolveTargets>, { ok: true }>,
  options: CliOptions & Readonly<{ now: () => Date; clock: Clock; secretInput?: string; timeoutMs: number }>,
) {
  const { contract } = command;
  const name = commandName(command.path);
  const invocation = renderCommandLine(command.path, contract, input);
  const run = yield* createRunDirectory({
    repositoryRoot: options.repositoryRoot,
    environment: options.environment,
    path: command.path,
    now: options.now(),
    metadata: { command: invocation, operation: contract.id, mutating: contract.mutating, startedAt: options.clock.startedAt },
  });
  const progress: RunProgress = createRunProgress(
    run,
    { command: invocation, operation: contract.id, startedAt: options.clock.startedAt },
    options.now,
  );

  const fanOut = resolution.facet !== undefined;
  const writes = input.apply === true;
  const steps: StepRecord[] = resolution.skipped.map(({ name: target, reason }) => (
    { name: `${target}/resolve-target`, status: 'skipped', durationMs: 0, detail: reason }
  ));
  const results: Record<string, OperationResult> = {};
  let first: Readonly<{ target: RunTarget; run: TargetRun }> | undefined;
  let interrupted = false;
  for (const target of resolution.targets) {
    if (interrupted) {
      steps.push({ name: `${target.name}/resolve-target`, status: 'skipped', durationMs: 0, detail: 'Not run after the run was interrupted' });
      continue;
    }
    if (first && writes) {
      steps.push({ name: `${target.name}/resolve-target`, status: 'skipped', durationMs: 0, detail: `Not run after ${first.target.name} did not pass` });
      continue;
    }
    const done = [...steps];
    const targetRun: TargetRun = yield* runTarget(contract, input, target, run, options, (current, currentStep) => {
      progress.update([...done, ...current], currentStep);
    });
    steps.push(...targetRun.steps);
    if (target.name) results[target.name] = targetRun.result;
    if (targetRun.result.status !== 'passed') first ??= { target, run: targetRun };
    if (!fanOut) first ??= { target, run: targetRun };
    if (targetRun.interrupted) interrupted = true;
  }
  run.log.end();

  const status = fanOut
    ? worstStatus(Object.values(results).map((result) => result.status))
    : first!.run.result.status;
  const failing = status === 'passed' ? undefined : first;
  const failedStep = steps.find((step) => step.status !== 'passed' && step.status !== 'skipped')?.name;
  const retry = failing?.target.name && resolution.facet
    ? renderCommandLine(command.path, contract, { ...input, [resolution.facet]: failing.target.name })
    : invocation;
  const debugCommand = failing
    ? (failing.run.debug ? renderReference(options.registry, failing.run.debug) : undefined) ?? retry
    : undefined;
  const single = fanOut ? undefined : first!.run.result;
  const reason = fanOut
    ? (failing ? `${failing.target.name}: ${failing.run.result.reason ?? failing.run.result.status}` : undefined)
    : single!.reason;

  const envelope: Envelope = {
    command: name,
    status,
    runId: run.id,
    startedAt: options.clock.startedAt,
    durationMs: options.clock.elapsed(),
    steps,
    ...(failedStep ? { failedStep } : {}),
    ...(reason ? { reason } : {}),
    ...(debugCommand ? { debugCommand } : {}),
    ...(failing?.run.missing?.length ? { missing: failing.run.missing } : {}),
    logPath: run.logPath,
    outcomePath: relative(options.repositoryRoot, join(run.path, OUTCOME_FILE)),
    ...(single?.artifactPath ? { artifactPath: single.artifactPath } : {}),
    ...(single?.diffPath ? { diffPath: single.diffPath } : {}),
    ...(fanOut ? { data: { targets: results } } : single?.data === undefined ? {} : { data: single.data }),
  };
  yield* progress.finish(envelope, interrupted);
  // The run's outcome and envelope stand; a run log that could not be written is reported beside them.
  yield* portStep(() => finished(run.log)).pipe(Effect.catch((error) => Effect.sync(() => {
    process.stderr.write(`[warn] Could not write the run log ${run.logPath}: ${redactCliText(error instanceof Error ? error.message : String(error))}\n`);
  })));
  return envelope;
});
