import { z } from 'zod';

/**
 * The operation contract every `daoyuan` command is bound to. Contracts are
 * declared by the CLI's domains; each names the module implementing it, which
 * lives in the workspace whose code it adapts. The CLI delivery layer only
 * parses flags into `input`, runs `run` in a worker and reports the result.
 * Operations never read argv, env files or the TTY, and never exit the process.
 */
export type OperationStatus = 'passed' | 'failed' | 'blocked' | 'manual_required';
export type StepStatus = OperationStatus | 'skipped';

export type StepRecord = Readonly<{
  name: string;
  status: StepStatus;
  durationMs: number;
  detail?: string;
}>;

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
  log: OperationLogger;
  steps: StepRecorder;
  artifacts: ArtifactWriter;
  /** Aborted when the operation's deadline expires. */
  signal: AbortSignal;
  repositoryRoot: string;
  /** Absolute root of the workspace declared in the operation's runtime. */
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

export type OperationRuntime = Readonly<{
  /** Repository-relative workspace whose tsconfig and dependencies the operation uses. */
  workspace: string;
  /** Workspace-relative module whose default export implements the contract. */
  module: string;
  /** Node import conditions the operation's module graph requires. */
  conditions?: readonly string[];
}>;

/**
 * The cheap half of an operation: everything `--help` and `daoyuan schema`
 * need without loading the implementation's module graph.
 */
export type OperationContract<Input extends z.ZodObject = z.ZodObject> = Readonly<{
  /** Stable identifier, `<owner>.<domain>.<action>`. */
  id: string;
  summary: string;
  /** Flat strict object of strings, enums, booleans and string arrays. */
  input: Input;
  /** Mutating operations write only when their input says `apply`. */
  mutating: boolean;
  runtime: OperationRuntime;
  timeoutMs: number;
  stdin?: 'secret';
}>;

export type Operation<Input extends z.ZodObject = z.ZodObject> = OperationContract<Input> & Readonly<{
  run(input: z.output<Input>, context: OperationContext): Promise<OperationResult>;
}>;

export function defineOperationContract<Input extends z.ZodObject>(
  contract: OperationContract<Input>,
): OperationContract<Input> {
  return contract;
}

export function defineOperation<Input extends z.ZodObject>(
  contract: OperationContract<Input>,
  run: Operation<Input>['run'],
): Operation<Input> {
  return { ...contract, run };
}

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

/** A human decision or gate is required before the operation can continue. */
export function manualRequired(message: string, options?: ConstructorParameters<typeof OperationOutcomeError>[2]) {
  return new OperationOutcomeError('manual_required', message, options);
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
