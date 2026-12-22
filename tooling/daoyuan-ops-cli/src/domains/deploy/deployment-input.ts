import { blocked } from '@daoyuan/cli/operation';
import { InvalidDeploymentInputError } from '@daoyuan/cli/target';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

/** The variables an invalid deployment input names; `null` for any other failure. */
export function invalidDeploymentVariables(error: unknown): readonly string[] | null {
  return error instanceof InvalidDeploymentInputError ? error.variables : null;
}

/** Runs one deploy step, turning invalid deployment input into `blocked` with the variables it names. */
export function blockingInvalidInput<T>(worker: string, target: string, step: () => Promise<T>): Effect.Effect<T, unknown> {
  return portStep(step).pipe(Effect.mapError((error) => {
    const missing = invalidDeploymentVariables(error);
    return missing === null ? error : blocked(`${worker} ${target} Cloudflare deployment input is incomplete or invalid`, { missing });
  }));
}
