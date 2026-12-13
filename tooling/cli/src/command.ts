import { spawn } from 'node:child_process';
import { basename } from 'node:path';

import * as Effect from 'effect/Effect';

import { promiseFunction } from '@daoyuan/effect-kit/ports';

type CommandOptions = Readonly<{
  cwd: string;
  environment: NodeJS.ProcessEnv;
}>;

const runCommandEffect = Effect.fn('cli.command.run')(function* (
  command: string,
  arguments_: readonly string[],
  options: CommandOptions,
) {
  const step = [basename(command), arguments_[0]].filter(Boolean).join(' ');
  yield* Effect.callback<void, Error>((resume) => {
    const child = spawn(command, [...arguments_], {
      cwd: options.cwd,
      env: options.environment,
      stdio: 'inherit',
    });
    child.once('error', (cause) => {
      resume(Effect.fail(new Error(`Command ${step} could not start`, { cause })));
    });
    child.once('exit', (code, signal) => {
      if (code === 0) {
        resume(Effect.void);
        return;
      }
      resume(Effect.fail(new Error(
        signal
          ? `Command ${step} terminated by ${signal}`
          : `Command ${step} failed with exit code ${code ?? 'unknown'}`,
      )));
    });
    return Effect.sync(() => {
      child.kill();
    });
  });
});

/**
 * Runs one operational step with inherited output. Failures name the step only
 * by executable and first subcommand: later arguments and the environment can
 * hold credentials, and the step's own output was already inherited.
 */
export const runCommand: (
  command: string,
  arguments_: readonly string[],
  options: CommandOptions,
) => Promise<void> = promiseFunction(runCommandEffect);
