import { safeFailureCode, SYSTEM_ERROR_CODE } from '@daoyuan/cli/failure';
import { blocked, failed } from '@daoyuan/cli/operation';
import { InvalidDeploymentInputError } from '@daoyuan/cli/target';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

/** Runs one deploy step, turning invalid deployment input into `blocked` with the variables it names. */
export function blockingInvalidInput<T>(
  worker: string,
  target: string,
  step: () => Promise<T>,
  otherFailure: (error: unknown) => unknown = (error) => error,
): Effect.Effect<T, unknown> {
  return portStep(step).pipe(Effect.mapError((error) => (error instanceof InvalidDeploymentInputError
    ? blocked(`${worker} ${target} Cloudflare deployment input is incomplete or invalid`, { missing: error.variables })
    : otherFailure(error))));
}

/**
 * Reads the deployment input. A failure other than invalid variables can quote
 * the offending value, so only its system code or error name is kept.
 */
export function readDeploymentInput<T>(worker: string, target: string, read: () => Promise<T>): Effect.Effect<T, unknown> {
  return blockingInvalidInput(worker, target, read, (error) => failed(
    `${worker} ${target} Cloudflare deployment input could not be read (${safeFailureCode(error, SYSTEM_ERROR_CODE, error instanceof Error ? error.name : typeof error)})`,
  ));
}
