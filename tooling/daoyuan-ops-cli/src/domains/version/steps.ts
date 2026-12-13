import { spawn } from 'node:child_process';
import { join } from 'node:path';

import * as Effect from 'effect/Effect';

import type { OperationContext, OperationStatus } from '@daoyuan/cli/operation';

/**
 * Runs one registered `version` step command as its own CLI run. Each step
 * then executes in its owner's workspace with its own conditions and run
 * directory, and later steps load the registration an earlier step wrote,
 * which an in-process import of the already-loaded definitions could not.
 */
export type StepFlags = Readonly<Record<string, string | boolean | readonly string[] | undefined>>;

export type StepEnvelope = Readonly<{
  command: string;
  status: OperationStatus;
  runId?: string;
  durationMs?: number;
  failedStep?: string;
  reason?: string;
  debugCommand?: string;
  missing?: readonly string[];
  logPath?: string;
  artifactPath?: string;
  diffPath?: string;
  data?: Readonly<Record<string, unknown>>;
}>;

export type StepRunner = (path: readonly string[], flags: StepFlags) => Effect.Effect<StepEnvelope, unknown>;

function kebab(key: string): string {
  return key.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`);
}

export function stepArguments(path: readonly string[], flags: StepFlags): string[] {
  const tokens = [...path];
  for (const [key, value] of Object.entries(flags)) {
    if (value === undefined || value === false) continue;
    if (value === true) tokens.push(`--${kebab(key)}`);
    else tokens.push(`--${kebab(key)}`, Array.isArray(value) ? value.join(',') : String(value));
  }
  return tokens;
}

/** The step's command line, as an agent would rerun it. */
export function stepCommand(path: readonly string[], flags: StepFlags): string {
  return ['daoyuan', ...stepArguments(path, flags)]
    .map((token) => (/^[\w@%+=:,./-]+$/u.test(token) ? token : `'${token.replaceAll('\'', '\'\\\'\'')}'`))
    .join(' ');
}

export function cliStepRunner(context: OperationContext): StepRunner {
  const entry = join(context.repositoryRoot, 'tooling/daoyuan-ops-cli/bin/daoyuan.mjs');
  return (path, flags) => Effect.callback<StepEnvelope, unknown>((resume) => {
    const child = spawn(process.execPath, [entry, ...stepArguments(path, flags)], {
      cwd: context.repositoryRoot,
      env: { ...context.environment },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const output: Buffer[] = [];
    const abort = () => child.kill('SIGTERM');
    context.signal.addEventListener('abort', abort, { once: true });
    child.stdout.on('data', (chunk: Buffer) => output.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => context.log.info(chunk.toString('utf8').trimEnd()));
    child.once('error', (error) => {
      context.signal.removeEventListener('abort', abort);
      resume(Effect.fail(error));
    });
    child.once('close', () => {
      context.signal.removeEventListener('abort', abort);
      const line = Buffer.concat(output).toString('utf8').trim().split('\n').at(-1) ?? '';
      try {
        resume(Effect.succeed(JSON.parse(line) as StepEnvelope));
      } catch {
        resume(Effect.fail(new Error(`${stepCommand(path, flags)} did not print an envelope`)));
      }
    });
    // An interrupted step stops its command as the operation's deadline does.
    return Effect.sync(abort);
  });
}
