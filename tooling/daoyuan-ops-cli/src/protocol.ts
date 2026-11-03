import type { OperationReference, OperationResult, StepRecord } from '@daoyuan/cli/operation';

/** IPC between the supervisor and its operation worker. */
export type WorkerStart = Readonly<{
  type: 'start';
  implementation: string;
  operationId: string;
  input: Readonly<Record<string, unknown>>;
  repositoryRoot: string;
  runDirectory: string;
  timeoutMs: number;
  secretInput?: string;
}>;

export type WorkerMessage =
  | Readonly<{ type: 'step-start'; name: string }>
  | Readonly<{ type: 'step'; record: StepRecord; debug?: OperationReference }>
  | Readonly<{
    type: 'result';
    result: OperationResult;
    missing?: readonly string[];
    debug?: OperationReference;
    /** `process.exitCode` set by legacy code the operation called. */
    exitCode?: number;
  }>;
