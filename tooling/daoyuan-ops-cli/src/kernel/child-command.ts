import { spawn, type ChildProcess } from 'node:child_process';
import { join } from 'node:path';

import * as z from 'zod';

import { awaitCommand, type CommandFailed } from '@daoyuan/cli/command';
import type { OperationContext } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';

import { outcomeFields } from './envelope';
import { quote } from './flags';

/**
 * Runs another registered `daoyuan` command as its own run, with its own
 * run ID, steps, `outcome.json` and deadline, and returns its envelope.
 * Composites call commands this way when they run in another workspace,
 * so each composed step stays the exact command an operator can rerun.
 * The child stays in this operation's process group and stops with it.
 */
const envelopeSchema = z.object({
  command: z.string(),
  ...outcomeFields,
  runId: z.string().optional(),
  missing: z.array(z.string()).optional(),
  logPath: z.string().optional(),
  outcomePath: z.string().optional(),
  artifactPath: z.string().optional(),
  diffPath: z.string().optional(),
  data: z.unknown().optional(),
});
export type ChildEnvelope = z.infer<typeof envelopeSchema>;

/** The command line an operator would type for these arguments. */
export function renderDaoyuan(args: readonly string[]): string {
  return ['daoyuan', ...args].map(quote).join(' ');
}

/** Waits for a child of this operation, which the operation's deadline stops as Ctrl-C does. */
export function awaitOperationChild(context: OperationContext, child: ChildProcess, command: string): Effect.Effect<void, CommandFailed> {
  const stop = () => { child.kill('SIGINT'); };
  context.signal.addEventListener('abort', stop, { once: true });
  return awaitCommand(child, command, 'SIGINT').pipe(
    Effect.ensuring(Effect.sync(() => { context.signal.removeEventListener('abort', stop); })),
  );
}

export const runDaoyuan = Effect.fn('ops-cli.run-daoyuan')(function* (context: OperationContext, args: readonly string[]) {
  // `DAOYUAN_BIN` substitutes the entry point, for composite tests.
  const bin = context.environment.DAOYUAN_BIN ?? join(context.repositoryRoot, 'tooling/daoyuan-ops-cli/bin/daoyuan.mjs');
  const command = renderDaoyuan(args);
  const child = spawn(process.execPath, [bin, ...args], {
    cwd: context.repositoryRoot,
    env: context.environment as NodeJS.ProcessEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString('utf8'); });
  child.stderr.on('data', (chunk: Buffer) => context.log.warn(chunk.toString('utf8').trimEnd()));
  // A command that did not pass exits nonzero and still prints its envelope.
  const ended = yield* Effect.result(awaitOperationChild(context, child, command));
  return yield* Effect.try({
    try: () => envelopeSchema.parse(JSON.parse(stdout.trim().split('\n').at(-1) ?? '')),
    catch: (cause) => new Error(
      `${command} did not print one envelope${Result.isFailure(ended) ? ` (${ended.failure.message})` : ''}`,
      { cause },
    ),
  });
});
