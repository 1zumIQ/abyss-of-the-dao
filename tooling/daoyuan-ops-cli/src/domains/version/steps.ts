import type { OperationContext } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';
import * as z from 'zod';

import { renderDaoyuan, runDaoyuan, type ChildEnvelope } from '../../kernel/child-command';
import { kebab } from '../../kernel/flags';

/**
 * Runs one registered `version` step command as its own CLI run. Each step
 * then executes in its owner's workspace with its own conditions and run
 * directory, and later steps load the registration an earlier step wrote,
 * which an in-process import of the already-loaded definitions could not.
 */
export type StepFlags = Readonly<Record<string, string | boolean | readonly string[] | undefined>>;

const stepDataSchema = z.record(z.string(), z.unknown());

export type StepEnvelope = Readonly<Omit<ChildEnvelope, 'data'> & { data?: Readonly<Record<string, unknown>> }>;

export type StepRunner = (path: readonly string[], flags: StepFlags) => Effect.Effect<StepEnvelope, unknown>;

export function stepArguments(path: readonly string[], flags: StepFlags): string[] {
  const tokens = [...path];
  for (const [key, value] of Object.entries(flags)) {
    if (value === undefined || value === false) continue;
    const flag = `--${kebab(key)}`;
    if (value === true) {
      tokens.push(flag);
      continue;
    }
    const text = Array.isArray(value) ? value.join(',') : String(value);
    // A separate value that starts with `--` would parse as the next flag.
    if (text.startsWith('--')) tokens.push(`${flag}=${text}`);
    else tokens.push(flag, text);
  }
  return tokens;
}

/** The step's command line, as an agent would rerun it. */
export function stepCommand(path: readonly string[], flags: StepFlags): string {
  return renderDaoyuan(stepArguments(path, flags));
}

export function cliStepRunner(context: OperationContext): StepRunner {
  return (path, flags) => runDaoyuan(context, stepArguments(path, flags)).pipe(
    Effect.map((envelope) => ({ ...envelope, data: stepDataSchema.safeParse(envelope.data).data })),
  );
}
