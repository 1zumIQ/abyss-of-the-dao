import * as z from 'zod';

/**
 * What every `daoyuan` capability reports, and the context it runs with. The
 * CLI owns contracts and implementations; App libraries a capability calls
 * may throw the outcome errors below. Operations never read argv, env files
 * or the TTY, and never exit the process.
 */
export const operationStatusSchema = z.enum(['passed', 'failed', 'blocked', 'manual_required']);
export type OperationStatus = z.output<typeof operationStatusSchema>;

export const stepRecordSchema = z.object({
  name: z.string(),
  status: z.enum([...operationStatusSchema.options, 'skipped']),
  durationMs: z.number(),
  detail: z.string().optional(),
});
export type StepRecord = Readonly<z.output<typeof stepRecordSchema>>;

/** Another operation an agent should run to inspect or retry a failed step. */
export type OperationReference = Readonly<{
  operation: string;
  input: Readonly<Record<string, unknown>>;
}>;

export interface OperationLogger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

export interface StepRecorder {
  /**
   * Runs one named step. A failure is recorded with its outcome status and
   * rethrown, so a composite stops at its first failed step.
   */
  run<T>(name: string, step: () => Promise<T>, options?: Readonly<{ debug?: OperationReference }>): Promise<T>;
  skip(name: string, detail: string): void;
}

export interface ArtifactWriter {
  /** Absolute path of a run artifact, for tools that write files themselves. */
  path(name: string): string;
  /** Writes a run artifact and returns its repository-relative path. */
  write(name: string, content: string | Uint8Array): Promise<string>;
  /** Writes a value as pretty-printed JSON and returns its repository-relative path. */
  writeJson(name: string, value: unknown): Promise<string>;
}

export type OperationContext = Readonly<{
  /** The supervisor's run, available before any child operation starts. */
  runId: string;
  log: OperationLogger;
  steps: StepRecorder;
  artifacts: ArtifactWriter;
  /** Aborted when the operation's deadline expires. */
  signal: AbortSignal;
  repositoryRoot: string;
  /** Absolute root of the workspace the operation runs in. */
  workspaceRoot: string;
  environment: Readonly<Record<string, string | undefined>>;
  /** Piped secret input, only for operations declaring `stdin: 'secret'`. */
  secretInput?: string;
}>;

export type OperationResult<Data = unknown> = Readonly<{
  status: OperationStatus;
  reason?: string;
  data?: Data;
  artifactPath?: string;
  diffPath?: string;
}>;

/** A thrown outcome other than `failed`; any other error means `failed`. */
export class OperationOutcomeError extends Error {
  readonly status: Exclude<OperationStatus, 'passed'>;
  readonly missing: readonly string[];
  readonly debug?: OperationReference;

  constructor(
    status: Exclude<OperationStatus, 'passed'>,
    message: string,
    options: Readonly<{ missing?: readonly string[]; debug?: OperationReference; cause?: unknown }> = {},
  ) {
    super(message, { cause: options.cause });
    this.name = 'OperationOutcomeError';
    this.status = status;
    this.missing = options.missing ?? [];
    this.debug = options.debug;
  }
}

/** Missing credentials, provider login or environment: fix the environment and retry. */
export function blocked(message: string, options?: ConstructorParameters<typeof OperationOutcomeError>[2]) {
  return new OperationOutcomeError('blocked', message, options);
}

export function failed(message: string, options?: ConstructorParameters<typeof OperationOutcomeError>[2]) {
  return new OperationOutcomeError('failed', message, options);
}

/** An optional switch flag, `--apply` style. */
export function switchFlag(description: string) {
  return z.boolean().default(false).describe(description);
}

/** The artifact text {@link ArtifactWriter.writeJson} writes: pretty JSON and a final newline. */
export function formatJsonArtifact(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/**
 * The outcome of a read-only plan: with `check`, pending changes are drift and
 * fail the operation; otherwise the plan is reported and passes.
 */
export function driftOutcome(
  label: string,
  changes: Readonly<{ update: number; add: number }>,
  check: boolean,
): Readonly<{ status: 'passed' } | { status: 'failed'; reason: string }> {
  if (!check || changes.update + changes.add === 0) return { status: 'passed' };
  return { status: 'failed', reason: `${label} has drifted: ${changes.update} to update, ${changes.add} to add` };
}
