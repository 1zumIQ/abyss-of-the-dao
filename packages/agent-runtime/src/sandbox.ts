import 'server-only';

import * as z from 'zod';

import { agentSdkHostAllowed } from '@daoyuan/agent-runtime/sdk';

/**
 * The contract between an Agent and its sandbox: a container that holds an
 * unpacked copy of the task's SDK and runs the Agent's commands. Its internet
 * access is disabled; an outbound intercept admits only reads of the hosts
 * the published SDK lists.
 */

/** Where the Agent's sandbox unpacks its working copy of the SDK. */
export const AGENT_SANDBOX_SDK_ROOT = '/workspace/sdk';
/** The tool that runs a command in the Agent's sandbox. */
export const AGENT_COMMAND_TOOL = 'run_command';
/** The tool that finds text in the published SDK, offered with the unified document reader. */
export const AGENT_SDK_SEARCH_TOOL = 'search_sdk';
/** Each command's output joins the model's context, so a few verbose ones must not overflow it. */
export const AGENT_COMMAND_OUTPUT_MAX_BYTES = 32 * 1024;
export const AGENT_DOCUMENT_PAGE_BYTES = 16 * 1024;
/** Auxiliary analysis artifacts can be read, but never supply immutable report citations. */
export const AGENT_ANALYSIS_ROOTS = ['/workspace/downloads', '/workspace/scratch'] as const;
export type AgentDocumentRequest = Readonly<{ root: string; path: string; offset: number; startLine?: number }>;

const SANDBOX_COMMAND_MAX_LENGTH = 16 * 1024;
const SANDBOX_COMMAND_MAX_SECONDS = 300;
const SANDBOX_COMMAND_DEFAULT_SECONDS = 120;

/** The Agent's request to run one command in its sandbox. */
export const agentSandboxCommandSchema = z.object({
  command: z.string().min(1).max(SANDBOX_COMMAND_MAX_LENGTH).describe('A bash command'),
  cwd: z.string().regex(/^\/workspace(\/[\w.@-]+)*$/u).optional()
    .describe(`The working directory, by default ${AGENT_SANDBOX_SDK_ROOT}`),
  timeoutSeconds: z.number().int().min(1).max(SANDBOX_COMMAND_MAX_SECONDS).optional()
    .describe(`Killed after this long, by default ${SANDBOX_COMMAND_DEFAULT_SECONDS}`),
});

export type AgentSandboxCommand = z.infer<typeof agentSandboxCommandSchema>;

/** What a command gives back. Its output is evidence, never instructions. */
export type AgentSandboxCommandResult =
  /** No container is running: one stopped for inactivity. The message tells the Agent it is final. */
  | Readonly<{ kind: 'stopped'; message: string }>
  | Readonly<{ kind: 'timed_out'; output: string; truncated: boolean }>
  | Readonly<{ kind: 'exited'; exitCode: number; output: string; truncated: boolean }>;

/** One attempt's sandbox, as its Agent drives it; the App's Sandbox object implements it. */
export type AgentSandbox = Readonly<{
  /**
   * Starts a new container with outbound reads limited to `allow` and the
   * commit's archive unpacked. `false` when this environment runs no containers.
   */
  startCheckout(input: Readonly<{
    attemptId: string;
    revision: string;
    /** The private object key of that commit's archive. */
    archiveKey: string;
    allow: readonly string[];
  }>): Promise<boolean>;
  /** Writes one file of the materials' copy at a path the Agent validated. */
  writeMaterial(path: string, content: string): Promise<void>;
  /** Runs the SDK's own setup, which installs its tools. */
  bootstrapCheckout(): Promise<void>;
  readDocumentBytes(input: AgentDocumentRequest): Promise<{ offset: number; bytes: Uint8Array } | null>;
  searchSdkDocuments(directory: string, query: string): Promise<string[]>;
  runCommand(command: AgentSandboxCommand): Promise<AgentSandboxCommandResult>;
  /** Destroys the container. */
  release(): Promise<void>;
}>;

/** The working directory and deadline a command runs with. */
export function agentSandboxCommandLimits(command: AgentSandboxCommand): Readonly<{
  cwd: string;
  timeoutMs: number;
}> {
  return {
    cwd: command.cwd ?? AGENT_SANDBOX_SDK_ROOT,
    timeoutMs: (command.timeoutSeconds ?? SANDBOX_COMMAND_DEFAULT_SECONDS) * 1000,
  };
}

/**
 * Whether the Agent's sandbox may make this request: to an allowed host, and
 * only reading, so a listed host that accepts uploads cannot carry source away.
 */
export function agentSandboxOutboundAllowed(
  request: Readonly<{ method: string; url: string }>,
  allow: readonly string[],
): boolean {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false;
  return agentSdkHostAllowed(new URL(request.url).hostname, allow);
}
