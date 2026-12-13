import { spawn } from 'node:child_process';
import { join } from 'node:path';

import { z } from 'zod';

import type { OperationContext } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';

/**
 * Runs another registered `daoyuan` command as its own run, with its own
 * run ID, steps, `outcome.json` and deadline, and returns its envelope.
 * Composites call commands this way when they run in another workspace,
 * so each composed step stays the exact command an operator can rerun.
 * The child stays in this operation's process group and stops with it.
 */
const envelopeSchema = z.looseObject({
  command: z.string(),
  status: z.enum(['passed', 'failed', 'blocked', 'manual_required']),
  runId: z.string().optional(),
  durationMs: z.number().optional(),
  failedStep: z.string().optional(),
  reason: z.string().optional(),
  debugCommand: z.string().optional(),
  missing: z.array(z.string()).optional(),
  outcomePath: z.string().optional(),
  artifactPath: z.string().optional(),
  data: z.unknown().optional(),
});
export type ChildEnvelope = z.infer<typeof envelopeSchema>;

export function renderDaoyuan(args: readonly string[]): string {
  return ['daoyuan', ...args.map((arg) => (/^[\w./:=@,+-]+$/u.test(arg) ? arg : `'${arg.replaceAll("'", "'\\''")}'`))].join(' ');
}

export const runDaoyuan = Effect.fn('ops-cli.acceptance.run-daoyuan')(function* (context: OperationContext, args: readonly string[]) {
  // `DAOYUAN_BIN` substitutes the entry point, for composite tests.
  const bin = context.environment.DAOYUAN_BIN ?? join(context.repositoryRoot, 'tooling/daoyuan-ops-cli/bin/daoyuan.mjs');
  return yield* Effect.callback<ChildEnvelope, unknown>((resume) => {
    const child = spawn(process.execPath, [bin, ...args], {
      cwd: context.repositoryRoot,
      env: context.environment as NodeJS.ProcessEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk: Buffer) => context.log.warn(chunk.toString('utf8').trimEnd()));
    const abort = () => child.kill('SIGINT');
    context.signal.addEventListener('abort', abort, { once: true });
    child.once('error', (error) => { resume(Effect.fail(error)); });
    child.once('close', () => {
      context.signal.removeEventListener('abort', abort);
      const parsed = envelopeSchema.safeParse((() => {
        try {
          return JSON.parse(stdout.trim().split('\n').at(-1) ?? '') as unknown;
        } catch {
          return null;
        }
      })());
      resume(parsed.success ? Effect.succeed(parsed.data) : Effect.fail(new Error(`${renderDaoyuan(args)} did not print one envelope`)));
    });
    // An interrupted run stops the child as the operation's deadline does.
    return Effect.sync(abort);
  });
});
