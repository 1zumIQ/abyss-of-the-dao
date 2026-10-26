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

/**
 * The solver refused input that the adapter's own schema accepted, so the two
 * runtimes' validators disagree. The check remains incomplete; this error
 * keeps the solver's reason for the Worker's diagnostic record.
 */
export class LocalPreviewSolverRejectionError extends Error {
  readonly code = 'LOCAL_PREVIEW_SOLVER_REJECTED' as const;

  constructor(
    readonly reason: 'invalid-input' | 'unsupported-schema',
    options?: ErrorOptions,
  ) {
    super(`Local preview solver rejected its input: ${reason}`, options);
    this.name = 'LocalPreviewSolverRejectionError';
  }
}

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
  memoryByteLength(): number | null;
  /** Terminates the currently executing solve, when the kernel is isolated. */
  cancelCurrent?(): void;
  dispose?(): void;
}>;

export function createJsonLocalPreviewSolverKernelV1(input: Readonly<{
  solveJson(value: string): string;
  memoryByteLength?: () => number | null;
}>): LocalPreviewSolverKernelV1 {
  return Object.freeze({
    async solve(value) {
      let output: string;
      try {
        output = input.solveJson(JSON.stringify(value));
      } catch (error) {
        throw asLocalPreviewSolverFailureError(error, 'solver-execution');
      }
      try {
        return JSON.parse(output) as unknown;
      } catch (error) {
        throw asLocalPreviewSolverFailureError(error, 'output-validation');
      }
    },
    memoryByteLength: input.memoryByteLength ?? (() => null),
  });
}
