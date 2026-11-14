import type { OperationReference, OperationResult, StepRecord } from '@daoyuan/cli/operation';

import type { SubjectReference } from './declarations';

/** IPC between the supervisor and its operation worker. */
export type WorkerStart = Readonly<{
  type: 'start';
  /** File URL of the module implementing the operation. */
  implementation: string;
  operationId: string;
  input: Readonly<Record<string, unknown>>;
  repositoryRoot: string;
  runId: string;
  runDirectory: string;
  /** Epoch milliseconds at which the operation's signal aborts; absent for streaming commands. */
  deadline?: number;
  secretInput?: string;
  /** The target the capability runs for, found again from its declaration. */
  subject: SubjectReference;
  /** The registered contract; the worker refuses an implementation that differs from it. */
  contract: Readonly<{ inputSchema: string; mutating: boolean }>;
  /** Load and compare the implementation without running it. */
  probe?: true;
}>;

export type WorkerMessage =
  | Readonly<{ type: 'log'; level: 'info' | 'warn' | 'error'; message: string }>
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
