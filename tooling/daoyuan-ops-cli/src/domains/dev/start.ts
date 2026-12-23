import { spawn } from 'node:child_process';
import { join } from 'node:path';
import * as Effect from 'effect/Effect';

import { defineOperation } from '../../kernel/operation';
import { relayStopSignals, STOP_SIGNALS } from '../../kernel/stop-signals';
import { devStartContract } from './contract';

/** The launcher owns zone ports, origins and the zone-to-App map; `dev start` only runs it. */
export const DEVELOPMENT_LAUNCHER = 'tooling/dev/run-development.ts';

/** The launcher arguments for `dev start`'s flags. */
export function launcherArguments(input: Readonly<{ zone?: readonly string[]; clean?: boolean }>): string[] {
  return [...(input.zone ?? []).map((zone) => `--zone=${zone}`), ...(input.clean === true ? ['--clean'] : [])];
}

/** Streams every server's output to the terminal until they stop. */
export default defineOperation(devStartContract, Effect.fn('ops-cli.dev.start')(function* (input, context) {
  const launcher = spawn(
    process.execPath,
    ['--import', 'tsx', join(context.repositoryRoot, DEVELOPMENT_LAUNCHER), ...launcherArguments(input)],
    { cwd: context.repositoryRoot, env: context.environment as NodeJS.ProcessEnv, stdio: 'inherit' },
  );
  const release = relayStopSignals(launcher);
  const { code, signal } = yield* Effect.callback<Readonly<{ code: number | null; signal: NodeJS.Signals | null }>, unknown>((resume) => {
    launcher.once('error', (error) => { resume(Effect.fail(error)); });
    launcher.once('exit', (code, signal) => { resume(Effect.succeed({ code, signal })); });
  }).pipe(Effect.ensuring(Effect.sync(release)));
  // A stop signal is the normal end; the supervisor re-raises the one it saw.
  if (code === 0 || (signal !== null && STOP_SIGNALS.includes(signal))) return { status: 'passed' };
  return yield* Effect.fail(new Error(`The development launcher ${signal === null ? `exited with code ${code}` : `was terminated by ${signal}`}`));
}));
