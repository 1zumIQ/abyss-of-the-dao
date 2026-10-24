import { spawn } from 'node:child_process';
import { basename } from 'node:path';

type CommandOptions = Readonly<{
  cwd: string;
  environment: NodeJS.ProcessEnv;
}>;

/**
 * Runs one operational step with inherited output. Failures name the step only
 * by executable and first subcommand: later arguments and the environment can
 * hold credentials, and the step's own output was already inherited.
 */
export async function runCommand(
  command: string,
  arguments_: readonly string[],
  options: CommandOptions,
): Promise<void> {
  const step = [basename(command), arguments_[0]].filter(Boolean).join(' ');
  await new Promise<void>((resolvePromise, reject) => {
    const child = spawn(command, [...arguments_], {
      cwd: options.cwd,
      env: options.environment,
      stdio: 'inherit',
    });
    child.once('error', (cause) => {
      reject(new Error(`Command ${step} could not start`, { cause }));
    });
    child.once('exit', (code, signal) => {
      if (code === 0) {
        resolvePromise();
        return;
      }
      reject(new Error(
        signal
          ? `Command ${step} terminated by ${signal}`
          : `Command ${step} failed with exit code ${code ?? 'unknown'}`,
      ));
    });
  });
}
