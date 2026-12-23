import { execFile, spawn, type ChildProcess, type ExecFileException } from 'node:child_process';
import { basename } from 'node:path';
import { promisify } from 'node:util';

import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';

import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

const execFileAsync = promisify(execFile);

export type CommandOptions = Readonly<{
  cwd: string;
  environment: NodeJS.ProcessEnv;
}>;

/** How a command ended when it did not exit with code 0. */
export type CommandEnd =
  | Readonly<{ reason: 'missing-executable' | 'interrupted' }>
  | Readonly<{ reason: 'start-failed'; errorCode: string }>
  | Readonly<{ reason: 'timed-out'; timeoutMs: number }>
  | Readonly<{ reason: 'terminated'; signal: NodeJS.Signals }>
  | Readonly<{ reason: 'exited'; exitCode: number }>;

function describeEnd(end: CommandEnd): string {
  switch (end.reason) {
    case 'missing-executable': return 'could not start: the executable is missing';
    case 'start-failed': return `could not start (${end.errorCode})`;
    case 'timed-out': return `timed out after ${end.timeoutMs} ms`;
    case 'interrupted': return 'was interrupted';
    case 'terminated': return `terminated by ${end.signal}`;
    case 'exited': return `failed with exit code ${end.exitCode}`;
  }
}

/**
 * A command that did not succeed. It names the command only by its label and
 * says how the process ended; what the process printed, its later arguments
 * and the path Node.js puts in a spawn error stay out.
 */
export class CommandFailed extends Data.TaggedError('CommandFailed')<{
  readonly command: string;
  readonly end: CommandEnd;
}> {
  override readonly message = `Command ${this.command} ${describeEnd(this.end)}`;
}

/** The executable and first subcommand: later arguments can hold credentials. */
function commandLabel(command: string, arguments_: readonly string[]): string {
  return [basename(command), arguments_[0]].filter(Boolean).join(' ');
}

function startFailure({ code }: NodeJS.ErrnoException): CommandEnd {
  return code === 'ENOENT' ? { reason: 'missing-executable' } : { reason: 'start-failed', errorCode: code ?? 'unknown' };
}

/** How a child that has exited ended, or `null` when it exited with code 0. */
export function commandEnd(exitCode: number | null, signal: NodeJS.Signals | null): CommandEnd | null {
  if (signal !== null) return { reason: 'terminated', signal };
  return exitCode === 0 ? null : { reason: 'exited', exitCode: exitCode ?? 1 };
}

/**
 * Waits until a spawned child has ended and its output has closed; fails with
 * how it ended unless it exited with code 0. Interrupting the wait stops the
 * child with `stopSignal`.
 */
export function awaitCommand(
  child: ChildProcess,
  command: string,
  stopSignal: NodeJS.Signals = 'SIGTERM',
): Effect.Effect<void, CommandFailed> {
  return Effect.callback<void, CommandFailed>((resume) => {
    const settle = (end: CommandEnd | null) => {
      resume(end === null ? Effect.void : Effect.fail(new CommandFailed({ command, end })));
    };
    child.once('error', (error) => { settle(startFailure(error)); });
    child.once('close', (exitCode, signal) => { settle(commandEnd(exitCode, signal)); });
    return Effect.sync(() => { child.kill(stopSignal); });
  });
}

/**
 * Runs one operational step with inherited output. Failures name the step only
 * by executable and first subcommand; its own output was already inherited.
 */
export const runCommand: (
  command: string,
  arguments_: readonly string[],
  options: CommandOptions,
) => Promise<void> = promiseFunction(Effect.fn('cli.command.run')((
  command: string,
  arguments_: readonly string[],
  options: CommandOptions,
) => awaitCommand(
  spawn(command, [...arguments_], { cwd: options.cwd, env: options.environment, stdio: 'inherit' }),
  commandLabel(command, arguments_),
)));

function capturedEnd(raised: ExecFileException, timeoutMs: number): CommandEnd {
  if (raised.name === 'AbortError') return { reason: 'interrupted' };
  if (typeof raised.code === 'string') return startFailure(raised as NodeJS.ErrnoException);
  // Only the deadline kills the child from here; another process's signal leaves `killed` false.
  if (raised.killed === true) return { reason: 'timed-out', timeoutMs };
  return commandEnd(raised.code ?? null, raised.signal ?? null) ?? { reason: 'exited', exitCode: 1 };
}

/**
 * Runs a probe and returns what it printed to stdout. A failure says how the
 * process ended and drops its output, which can echo a credential. `signal` is
 * the caller's own cancellation, beside an interruption of the step.
 */
export const captureCommand = Effect.fn('cli.command.capture')(function* (
  command: string,
  arguments_: readonly string[],
  options: CommandOptions & Readonly<{ timeoutMs: number; signal?: AbortSignal }>,
): Effect.fn.Return<string, CommandFailed> {
  const { stdout } = yield* portStep((interrupted) => execFileAsync(command, [...arguments_], {
    cwd: options.cwd,
    env: options.environment,
    timeout: options.timeoutMs,
    maxBuffer: Infinity,
    signal: options.signal ? AbortSignal.any([options.signal, interrupted]) : interrupted,
  }), (raised) => new CommandFailed({
    command: commandLabel(command, arguments_),
    end: capturedEnd(raised as ExecFileException, options.timeoutMs),
  }));
  return stdout;
});
