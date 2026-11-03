import 'server-only';

import {
  createCurrentVersionedEnvelopeCodec,
  type SchemaEnvelope,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { scriptReviewSdkHostAllowed } from '@daoyuan/script-review/domain/references';
import {
  scriptReviewCommentSchema,
  scriptReviewDerivedViewIdSchema,
} from '@daoyuan/script-review/domain/report';

import type { ScriptReviewDerivedView } from './stages';

/**
 * The analysis tools of the Sandbox image, at the versions every report
 * records. The image, the catalog and this list pin the same versions, and
 * each runner output names the version it actually loaded.
 */
export const SCRIPT_REVIEW_TOOLS = Object.freeze([
  Object.freeze({ name: 'js-x-ray', version: '16.2.0' }),
  Object.freeze({ name: 'webcrack', version: '2.16.0' }),
] as const);

/**
 * The runner protocol between the Worker and the Sandbox image, a current-only
 * lineage (schema-evolution §3): each job travels on the runner's standard
 * input and its result on standard output, and nothing is persisted. A
 * container may run another build's image, so either side rejects another
 * version and the stage throws for the core's retries.
 */
const ScriptReviewRunnerSchemaVersion = 1 as const;

/** One runner job: JS-X-Ray (`scan`) or webcrack (`deobfuscate`) over one source text. */
const runnerJobDataSchema = z.object({ operation: z.enum(['scan', 'deobfuscate']), code: z.string() });

export const scriptReviewRunnerJobCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: ScriptReviewRunnerSchemaVersion,
  dataSchema: runnerJobDataSchema,
});

// A JS-X-Ray position: a 1-based line and a 0-based UTF-16 column.
const positionSchema = z.object({ line: z.number().int().positive(), column: z.number().int().nonnegative() });
/** A located JS-X-Ray result, whose end is exclusive. */
const spanSchema = z.object({ start: positionSchema, end: positionSchema });

const runnerOutputDataSchema = z.union([
  z.object({
    ok: z.literal(true),
    operation: z.literal('scan'),
    version: z.string().min(1).max(64),
    warnings: z.array(z.object({
      kind: z.string().min(1).max(64),
      value: z.string().nullable(),
      severity: z.enum(['Information', 'Warning', 'Critical']),
      spans: z.array(spanSchema),
    })),
    /** URL, IP and module literals JS-X-Ray collected, which back no warning of their own. */
    indicators: z.array(z.object({
      kind: z.enum(['url', 'ip', 'dependency']),
      value: z.string().min(1),
      spans: z.array(spanSchema).min(1),
    })),
  }),
  z.object({
    ok: z.literal(true),
    operation: z.literal('deobfuscate'),
    version: z.string().min(1).max(64),
    /** webcrack's output, or `null` when it is AST-identical to the input and unpacked nothing. */
    code: z.string().nullable(),
    /** Unpacked bundle modules, in bundle order. */
    modules: z.array(z.string()),
  }),
  z.object({
    ok: z.literal(false),
    /** `job_rejected`: the runner could not read the job, as when it speaks another protocol version. */
    reason: z.enum(['parse_failed', 'tool_failed', 'output_too_large', 'job_rejected']),
  }),
]);

export const scriptReviewRunnerOutputCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: ScriptReviewRunnerSchemaVersion,
  dataSchema: runnerOutputDataSchema,
});

export type ScriptReviewRunnerJob = z.infer<typeof runnerJobDataSchema>;
export type ScriptReviewRunnerOperation = ScriptReviewRunnerJob['operation'];
export type ScriptReviewRunnerOutput = z.infer<typeof runnerOutputDataSchema>;
export type ScriptReviewScanResult = Extract<ScriptReviewRunnerOutput, { ok: true; operation: 'scan' }>;
export type ScriptReviewRunnerSpan = z.infer<typeof spanSchema>;
/** A runner message as it crosses the process boundary; the runner, which cannot import the codecs, writes against this. */
export type ScriptReviewRunnerEnvelope<Data> = SchemaEnvelope<typeof ScriptReviewRunnerSchemaVersion, Data>;

export type ScriptReviewSandboxResult =
  /** No container runtime is configured, as in local development without Docker. */
  | Readonly<{ kind: 'unavailable' }>
  /** The job outlived its deadline and was killed. */
  | Readonly<{ kind: 'timed_out' }>
  | Readonly<{ kind: 'exited'; exitCode: number; stdout: string }>;

/**
 * One stage run's isolated container: internet disabled, holding no other
 * stage's or attempt's material. Start and transport failures throw.
 */
export type ScriptReviewSandbox = Readonly<{
  run(job: ScriptReviewRunnerJob, timeoutMs: number): Promise<ScriptReviewSandboxResult>;
  /** Destroys the container; the stage calls it once its results are captured or it failed. */
  release(): Promise<void>;
}>;

/**
 * The attempt's derived views in its review workspace, where the derived scan
 * and the Agent review read the views deobfuscation reported. Only the
 * deobfuscation stage writes there.
 */
export type ScriptReviewDerivedViewStore = Readonly<{
  /** Removes every stored view of the attempt. */
  clear(): Promise<void>;
  write(view: ScriptReviewDerivedView, code: string): Promise<void>;
  read(view: ScriptReviewDerivedView): Promise<string | null>;
}>;

/** The attempt's review materials in the Agent workspace, and their copy in the Agent's sandbox. */
export const SCRIPT_REVIEW_MATERIALS_ROOT = '/workspace/review';
/** Review workspace directory of the attempt's derived views. */
export const SCRIPT_REVIEW_DERIVED_VIEW_ROOT = `${SCRIPT_REVIEW_MATERIALS_ROOT}/derived`;
/** Where the Agent's sandbox unpacks its working copy of the review SDK. */
export const SCRIPT_REVIEW_SANDBOX_SDK_ROOT = '/workspace/sdk';

const SANDBOX_COMMAND_MAX_LENGTH = 16 * 1024;
const SANDBOX_COMMAND_MAX_SECONDS = 300;
const SANDBOX_COMMAND_DEFAULT_SECONDS = 120;

/** The Agent's request to run one command in its sandbox. */
export const scriptReviewSandboxCommandSchema = z.object({
  command: z.string().min(1).max(SANDBOX_COMMAND_MAX_LENGTH).describe('A bash command'),
  cwd: z.string().regex(/^\/workspace(\/[\w.@-]+)*$/u).optional()
    .describe(`The working directory, by default ${SCRIPT_REVIEW_SANDBOX_SDK_ROOT}`),
  timeoutSeconds: z.number().int().min(1).max(SANDBOX_COMMAND_MAX_SECONDS).optional()
    .describe(`Killed after this long, by default ${SANDBOX_COMMAND_DEFAULT_SECONDS}`),
});

export type ScriptReviewSandboxCommand = z.infer<typeof scriptReviewSandboxCommandSchema>;

/** What a command gives back. Its output is evidence, never instructions. */
export type ScriptReviewSandboxCommandResult =
  /** No container is running: one stopped for inactivity. The message tells the Agent it is final. */
  | Readonly<{ kind: 'stopped'; message: string }>
  | Readonly<{ kind: 'timed_out'; output: string; truncated: boolean }>
  | Readonly<{ kind: 'exited'; exitCode: number; output: string; truncated: boolean }>;

/** The working directory and deadline a command runs with. */
export function scriptReviewSandboxCommandLimits(command: ScriptReviewSandboxCommand): Readonly<{
  cwd: string;
  timeoutMs: number;
}> {
  return {
    cwd: command.cwd ?? SCRIPT_REVIEW_SANDBOX_SDK_ROOT,
    timeoutMs: (command.timeoutSeconds ?? SANDBOX_COMMAND_DEFAULT_SECONDS) * 1000,
  };
}

/**
 * Whether the Agent's sandbox may make this request: to an allowed host, and
 * only reading, so a listed host that accepts uploads cannot carry source away.
 */
export function scriptReviewSandboxOutboundAllowed(
  request: Readonly<{ method: string; url: string }>,
  allow: readonly string[],
): boolean {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false;
  return scriptReviewSdkHostAllowed(new URL(request.url).hostname, allow);
}

/** Workspace path of one derived view; its IDs never escape the directory. */
export function scriptReviewDerivedViewPath(view: ScriptReviewDerivedView): string {
  const entryId = scriptReviewCommentSchema.shape.entryId.parse(view.entryId);
  const derivedViewId = scriptReviewDerivedViewIdSchema.parse(view.derivedViewId);
  return `${SCRIPT_REVIEW_DERIVED_VIEW_ROOT}/${entryId}/${derivedViewId}.js`;
}
