import type { LocalPreviewSolverInputV1 } from './wire';

export const localPreviewSolverFailureStages = [
  'worker-construction',
  'worker-load',
  'worker-runtime',
  'worker-communication',
  'wasm-initialization',
  'solver-execution',
  'output-validation',
] as const;

type LocalPreviewSolverFailureStage =
  typeof localPreviewSolverFailureStages[number];

/**
 * Stable infrastructure failure identity for every solver implementation.
 * Preserve original browser, Worker and WASM exceptions in `cause`. The Worker
 * channels carry the chain as text to the consented browser reporter.
 */
export class LocalPreviewSolverFailureError extends Error {
  readonly code = 'LOCAL_PREVIEW_SOLVER_FAILED' as const;

  constructor(
    readonly stage: LocalPreviewSolverFailureStage,
    options?: ErrorOptions,
  ) {
    super('Local preview solver infrastructure failed', options);
    this.name = 'LocalPreviewSolverFailureError';
  }
}

export const localPreviewIncompleteCheckReasons = [
  'invalid-input', 'unsupported-schema', 'request-invalid', 'compilation-failed',
] as const;
type IncompleteCheckReason = typeof localPreviewIncompleteCheckReasons[number];

/**
 * The solver, which alone validates the graph, refused what the adapter built.
 * The check remains incomplete; this error keeps the solver's reason for the
 * diagnostic records.
 */
export class LocalPreviewSolverRejectionError extends Error {
  readonly code = 'LOCAL_PREVIEW_SOLVER_REJECTED' as const;

  constructor(
    readonly reason: Extract<IncompleteCheckReason, 'invalid-input' | 'unsupported-schema'>,
    options?: ErrorOptions,
  ) {
    super(`Local preview solver rejected its input: ${reason}`, options);
    this.name = 'LocalPreviewSolverRejectionError';
  }
}

/** The adapter could not turn the request into solver input, so the solver never ran. */
export class LocalPreviewSolverInputError extends Error {
  readonly _tag = 'LocalPreviewSolverInputError' as const;
  readonly code = 'LOCAL_PREVIEW_SOLVER_INPUT_FAILED' as const;

  constructor(
    readonly reason: Extract<IncompleteCheckReason, 'request-invalid' | 'compilation-failed'>,
    options?: ErrorOptions,
  ) {
    super(`Local preview solver input could not be built: ${reason}`, options);
    this.name = 'LocalPreviewSolverInputError';
  }
}

/** A check that concluded as incomplete because of the code, not the selection. */
export type LocalPreviewIncompleteCheckError = LocalPreviewSolverRejectionError | LocalPreviewSolverInputError;

export class LocalPreviewSolverCancelledError extends Error {
  readonly code = 'LOCAL_PREVIEW_SOLVER_CANCELLED' as const;

  constructor(options?: ErrorOptions) {
    super('Local preview solver execution was cancelled', options);
    this.name = 'LocalPreviewSolverCancelledError';
  }
}

export function asLocalPreviewSolverFailureError(
  error: unknown,
  fallbackStage: LocalPreviewSolverFailureStage,
): LocalPreviewSolverFailureError {
  return error instanceof LocalPreviewSolverFailureError
    ? error
    : new LocalPreviewSolverFailureError(fallbackStage, { cause: error });
}

export type LocalPreviewSolverKernelV1 = Readonly<{
  solve(input: LocalPreviewSolverInputV1): Promise<unknown>;
  /** Terminates the currently executing solve, when the kernel is isolated. */
  cancelCurrent?(): void;
  dispose?(): void;
}>;

export function createJsonLocalPreviewSolverKernelV1(input: Readonly<{
  solveJson(value: string): string | Promise<string>;
}>): LocalPreviewSolverKernelV1 {
  return Object.freeze({
    async solve(value) {
      let output: string;
      try {
        output = await input.solveJson(JSON.stringify(value));
      } catch (error) {
        if (error instanceof LocalPreviewSolverCancelledError) throw error;
        throw asLocalPreviewSolverFailureError(error, 'solver-execution');
      }
      try {
        return JSON.parse(output) as unknown;
      } catch (error) {
        throw asLocalPreviewSolverFailureError(error, 'output-validation');
      }
    },
  });
}
