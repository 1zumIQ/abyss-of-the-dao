import { blocked } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

/**
 * Deployment input errors name variables only, in the shared
 * `Invalid Cloudflare … deployment input:` format, one `- NAME` line each.
 */
const INVALID_INPUT = /^Invalid Cloudflare (?:[A-Za-z]+ )?deployment input:/u;

/** The variables an invalid-input error names; `null` for any other failure. */
export function invalidDeploymentVariables(error: unknown): readonly string[] | null {
  if (!(error instanceof Error) || !INVALID_INPUT.test(error.message)) return null;
  return error.message.split('\n').slice(1).flatMap((line) => {
    const name = /^- ([A-Z][A-Z0-9_]*)$/u.exec(line)?.[1];
    return name ? [name] : [];
  });
}

/** Runs one deploy step, turning invalid deployment input into `blocked` with the variables it names. */
export function blockingInvalidInput<T>(worker: string, target: string, step: () => Promise<T>): Effect.Effect<T, unknown> {
  return portStep(step).pipe(Effect.mapError((error) => {
    const missing = invalidDeploymentVariables(error);
    return missing === null ? error : blocked(`${worker} ${target} Cloudflare deployment input is incomplete or invalid`, { missing });
  }));
}
