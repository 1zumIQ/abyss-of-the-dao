import { fork } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { finished } from 'node:stream/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

import type { OperationContract, OperationReference, OperationResult, StepRecord } from '@daoyuan/cli/operation';

import { commandHelp, commandList, commandSchema } from './describe';
import type { Envelope } from './envelope';
import { flagName, flagValue, inputJsonSchema, parseFlags, renderCommandLine, renderReference } from './flags';
import type { WorkerMessage, WorkerStart } from './protocol';
import type { CommandDefinition, CommandRegistry } from './registry';
import { commandName, commandsUnder, resolveCommand, selectOperation } from './registry';
import { createRunDirectory, redactingLines } from './run-directory';
import { readSecretStdin } from './stdin';

/**
 * Resolves argv to a command, answers `--help` and `schema` from contracts,
 * and runs everything else in an operation worker, turning its messages into
 * exactly one envelope. Never throws for operation or usage failures.
 */
export type CliOptions = Readonly<{
  registry: CommandRegistry;
  repositoryRoot: string;
  environment: Readonly<Record<string, string | undefined>>;
  stdin: NodeJS.ReadableStream & { isTTY?: boolean };
  now?: () => Date;
}>;

const KILL_GRACE_MS = 5_000;
const LOG_DRAIN_MS = 2_000;
const PROBE_TIMEOUT_MS = 60_000;
const STOP_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT'] as const;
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

export async function runCli(argv: readonly string[], options: CliOptions): Promise<Envelope> {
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
  const flags = tokens.slice(command.path.length);
  const schemaCommand = `daoyuan schema ${command.path.join(' ')}`;
  const selected = command.selector === undefined ? undefined : flagValue(flags, command.selector);
  const contract = selectOperation(command, selected);
  if (help) return passed(name, clock, commandHelp(command, contract));
  if (!contract) {
    const flag = flagName(command.selector!);
    return usageFailure(name, clock, `${flag}: ${selected === undefined ? 'Required' : `Unsupported value ${selected}`}`, {
      missing: [flag],
      debugCommand: schemaCommand,
    });
  }

  const parsed = parseFlags(flags, contract.input);
  if (!parsed.ok) {
    return usageFailure(name, clock, parsed.issues.map((issue) => `${issue.flag}: ${issue.message}`).join('; '), {
      missing: parsed.issues.map((issue) => issue.flag),
      debugCommand: schemaCommand,
    });
  }

  let secretInput: string | undefined;
  if (contract.stdin === 'secret') {
    try {
      secretInput = await readSecretStdin(options.stdin, { maxBytes: 8192, timeoutMs: 5_000 });
    } catch (error) {
      return usageFailure(name, clock, (error as Error).message, { missing: ['stdin'], debugCommand: schemaCommand });
    }
  }

  return superviseOperation(command, contract, parsed.input, { ...options, now, clock, secretInput });
}

/**
 * Forks the operation worker inside the operation's workspace, so its
 * tsconfig paths and import conditions apply, with stdin closed and output
 * piped. The worker leads its own process group for deadline kills.
 */
function forkWorker(
  contract: OperationContract,
  options: Readonly<{ repositoryRoot: string; environment: Readonly<Record<string, string | undefined>> }>,
) {
  const workspaceRoot = resolve(options.repositoryRoot, contract.runtime.workspace);
  const tsconfig = join(workspaceRoot, 'tsconfig.json');
  return fork(WORKER_ENTRY, [], {
    cwd: workspaceRoot,
    detached: true,
    env: { ...options.environment, ...(existsSync(tsconfig) ? { TSX_TSCONFIG_PATH: tsconfig } : {}) },
    execArgv: [
      '--import',
      TSX_LOADER,
      ...(contract.runtime.conditions ?? []).map((condition) => `--conditions=${condition}`),
    ],
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
}

type WorkerChild = ReturnType<typeof forkWorker>;
type ResultMessage = Extract<WorkerMessage, { type: 'result' }>;

function killProcessGroup(child: WorkerChild): void {
  try {
    if (child.pid !== undefined) process.kill(-child.pid, 'SIGKILL');
  } catch {
    // The process group already exited.
  }
}

/**
 * Starts the worker and settles once it has exited and its IPC channel has
 * drained, so a result sent just before `process.exit` is never lost.
 */
function runWorker(
  child: WorkerChild,
  start: WorkerStart,
  onMessage: (message: WorkerMessage) => void,
): Promise<Readonly<{ exit: number | null; result?: ResultMessage }>> {
  return new Promise((resolvePromise) => {
    let result: ResultMessage | undefined;
    let exit: number | null | undefined;
    let drained = false;
    const settle = () => {
      if (exit !== undefined && drained) resolvePromise({ exit, ...(result ? { result } : {}) });
    };
    child.on('message', (message: WorkerMessage) => {
      if (message.type === 'result') result = message;
      onMessage(message);
    });
    child.once('disconnect', () => {
      drained = true;
      settle();
    });
    child.once('error', () => {
      exit ??= null;
      drained = true;
      settle();
    });
    child.once('exit', (code) => {
      exit = code;
      if (!child.connected) drained = true;
      settle();
    });
    child.send(start);
  });
}

/** The implementing module of a contract, inside its workspace. */
function implementationUrl(repositoryRoot: string, contract: OperationContract): string {
  return pathToFileURL(resolve(repositoryRoot, contract.runtime.workspace, contract.runtime.module)).href;
}

/** What the worker compares an implementation against. */
function registeredContract(contract: OperationContract): WorkerStart['contract'] {
  return { inputSchema: JSON.stringify(inputJsonSchema(contract.input)), mutating: contract.mutating };
}

/** Loads a contract's implementation under its runtime and checks it against the registered contract. */
export async function probeOperation(
  contract: OperationContract,
  options: Readonly<{ repositoryRoot: string; environment: Readonly<Record<string, string | undefined>> }>,
): Promise<OperationResult> {
  const child = forkWorker(contract, options);
  child.stdout!.resume();
  child.stderr!.resume();
  const timer = setTimeout(() => killProcessGroup(child), PROBE_TIMEOUT_MS);
  const { result } = await runWorker(child, {
    type: 'start',
    implementation: implementationUrl(options.repositoryRoot, contract),
    operationId: contract.id,
    input: {},
    repositoryRoot: options.repositoryRoot,
    runDirectory: options.repositoryRoot,
    deadline: Date.now() + PROBE_TIMEOUT_MS,
    contract: registeredContract(contract),
    probe: true,
  }, () => undefined);
  clearTimeout(timer);
  killProcessGroup(child);
  return result?.result ?? { status: 'failed', reason: 'Worker exited before reporting' };
}

async function superviseOperation(
  command: CommandDefinition,
  contract: OperationContract,
  input: Readonly<Record<string, unknown>>,
  options: CliOptions & Readonly<{ now: () => Date; clock: Clock; secretInput?: string }>,
): Promise<Envelope> {
  const name = commandName(command.path);
  const invocation = renderCommandLine(command.path, contract, input);
  const run = await createRunDirectory({
    repositoryRoot: options.repositoryRoot,
    environment: options.environment,
    path: command.path,
    now: options.now(),
    metadata: { command: invocation, operation: contract.id, mutating: contract.mutating, startedAt: options.clock.startedAt },
  });

  const child = forkWorker(contract, options);
  const outputs = [child.stdout!.pipe(redactingLines('stdout')), child.stderr!.pipe(redactingLines('stderr'))];
  for (const output of outputs) output.pipe(run.log, { end: false });
  const logged = Promise.all(outputs.map((output) => finished(output)));

  const steps = new Map<string, StepRecord>();
  let stepDebug: OperationReference | undefined;
  let interruption: string | undefined;
  const stop = (reason: string) => {
    interruption ??= reason;
    killProcessGroup(child);
  };
  // The worker aborts its signal at `deadline`; the kill follows after a grace period.
  const deadline = Date.now() + contract.timeoutMs;
  const timer = setTimeout(() => stop(`Deadline of ${contract.timeoutMs} ms exceeded`), contract.timeoutMs + KILL_GRACE_MS);
  const onSignal = () => stop('Interrupted');
  for (const signal of STOP_SIGNALS) process.once(signal, onSignal);

  const { exit, result: message } = await runWorker(child, {
    type: 'start',
    implementation: implementationUrl(options.repositoryRoot, contract),
    operationId: contract.id,
    input,
    repositoryRoot: options.repositoryRoot,
    runDirectory: run.path,
    deadline,
    contract: registeredContract(contract),
    ...(options.secretInput === undefined ? {} : { secretInput: options.secretInput }),
  }, (event) => {
    if (event.type === 'step-start') {
      steps.set(event.name, { name: event.name, status: 'failed', durationMs: 0, detail: 'Step did not finish' });
    } else if (event.type === 'step') {
      steps.set(event.record.name, event.record);
      if (event.debug && !stepDebug && event.record.status !== 'passed' && event.record.status !== 'skipped') {
        stepDebug = event.debug;
      }
    }
  });
  clearTimeout(timer);
  for (const signal of STOP_SIGNALS) process.off(signal, onSignal);
  // Descendants that outlive the worker would hold the log pipes open; one
  // that left the process group is cut off after a short drain.
  killProcessGroup(child);
  await Promise.race([logged.catch(() => undefined), delay(LOG_DRAIN_MS)]);
  child.stdout!.destroy();
  child.stderr!.destroy();
  run.log.end();
  await finished(run.log).catch(() => undefined);

  const result: OperationResult = interruption
    ? { status: 'failed', reason: interruption }
    : message
      ? (message.result.status === 'passed' && message.exitCode
        ? { ...message.result, status: 'failed', reason: `Operation set exit code ${message.exitCode}` }
        : message.result)
      : { status: 'failed', reason: `Operation worker exited with code ${exit ?? 'unknown'} before reporting a result` };

  const recorded = [...steps.values()];
  const failedStep = recorded.find((step) => step.status !== 'passed' && step.status !== 'skipped')?.name;
  const debug = message?.debug ?? stepDebug;
  const debugCommand = result.status === 'passed'
    ? undefined
    : (debug ? renderReference(options.registry, debug) : undefined) ?? invocation;

  return {
    command: name,
    status: result.status,
    runId: run.id,
    startedAt: options.clock.startedAt,
    durationMs: options.clock.elapsed(),
    steps: recorded,
    ...(failedStep ? { failedStep } : {}),
    ...(result.reason ? { reason: result.reason } : {}),
    ...(debugCommand ? { debugCommand } : {}),
    ...(message?.missing?.length ? { missing: message.missing } : {}),
    logPath: run.logPath,
    ...(result.artifactPath ? { artifactPath: result.artifactPath } : {}),
    ...(result.diffPath ? { diffPath: result.diffPath } : {}),
    ...(result.data === undefined ? {} : { data: result.data }),
  };
}
