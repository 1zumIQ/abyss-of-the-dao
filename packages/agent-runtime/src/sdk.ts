import * as z from 'zod';

/**
 * An Agent SDK is a repository of instructions, project documents and
 * reference material, released by commit and independently of the Workers.
 * One commit is published to an immutable object prefix: its archive, its
 * trusted files one by one, and the manifest last. Each task owns its SDK:
 * the repository, the prefix, the contract number, the fields its `sdk.json`
 * adds and the manifest codec. The parts every SDK shares are stated here.
 */

/** Uploaded last, so its presence marks a complete publication of that commit. */
export const AGENT_SDK_MANIFEST = 'MANIFEST.json';
/** The whole SDK at that commit, which the Agent's sandbox unpacks. */
export const AGENT_SDK_ARCHIVE = 'sdk.tar.gz';
/** The Agent's instructions, which a turn uses as its system prompt. */
export const AGENT_SDK_INSTRUCTIONS = 'AGENTS.md';
/** The repository's own description of what it needs from the Worker. */
export const AGENT_SDK_DESCRIPTOR = 'sdk.json';
const SDK_INSTRUCTIONS_MAX_BYTES = 64 * 1024;

/** Whether the instructions are too large to send with every model request. */
export function agentSdkInstructionsTooLarge(instructions: string): boolean {
  return new TextEncoder().encode(instructions).length > SDK_INSTRUCTIONS_MAX_BYTES;
}

/** One SDK commit, which publications are keyed by and results record. */
export const agentSdkRevisionSchema = z.string().regex(/^[0-9a-f]{40}$/u);

/** A host, or `*.` and a domain. A bare `*` is never valid, so the allowlist stays a list. */
const hostSchema = z.string().max(253).regex(/^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/u);

/** The fields of `sdk.json` every SDK states. A task's descriptor adds its own between them. */
export const agentSdkDescriptorShape = Object.freeze({
  /**
   * What the Worker provides to the SDK: the workspace layout, the Agent's
   * tools and answer schema, and the sandbox. A publication of another
   * contract is unavailable, so an SDK commit can require a matching Worker.
   */
  contract: z.number().int().positive(),
  /** The hosts the Agent's sandbox may read from. */
  network: z.object({ allow: z.array(hostSchema).max(64) }),
});

const trustedPathSchema = z.string().max(512).regex(/^[\w.@/-]+$/u).refine(
  (path) => path.split('/').every((part) => part !== '' && part !== '.' && part !== '..'),
  { message: 'A trusted path stays inside the publication' },
);

/** What a manifest adds to the descriptor it restates. */
export const agentSdkManifestShape = Object.freeze({
  revision: agentSdkRevisionSchema,
  /** Project-written files uploaded individually for the Agent's workspace, including its instructions. */
  trusted: z.array(trustedPathSchema).min(1).max(256).refine(
    (paths) => paths.includes(AGENT_SDK_INSTRUCTIONS),
    { message: 'A publication carries the Agent instructions' },
  ),
});

export type AgentSdkDescriptor = Readonly<{
  contract: number;
  network: Readonly<{ allow: readonly string[] }>;
}>;

export type AgentSdkManifest = AgentSdkDescriptor & Readonly<{
  revision: string;
  trusted: readonly string[];
}>;

/** One task's SDK: its contract number and the schemas of its descriptor and manifest. */
export type AgentSdkDefinition<
  Descriptor extends AgentSdkDescriptor = AgentSdkDescriptor,
  Manifest extends Descriptor & AgentSdkManifest = Descriptor & AgentSdkManifest,
> = Readonly<{
  contract: number;
  /** Older published contracts this runtime can still execute. */
  previousContracts?: readonly number[];
  descriptorSchema: z.ZodType<Descriptor>;
  manifestCodec: Readonly<{
    encode(data: Manifest): unknown;
    safeDecode(value: unknown):
      | Readonly<{ success: true; data: Readonly<{ data: Manifest }> }>
      | Readonly<{ success: false }>;
  }>;
}>;

/** Both publication planning and execution of a pinned commit use the runtime's supported contracts. */
export function supportsAgentSdkContract(sdk: Readonly<{ contract: number; previousContracts?: readonly number[] }>, contract: number): boolean {
  return sdk.contract === contract || sdk.previousContracts?.includes(contract) === true;
}

/**
 * The manifest of a complete publication of `revision` under this Worker's
 * supported contracts, or `null` when the stored value is unreadable, names another
 * commit or needs another contract.
 */
export function compatibleAgentSdkManifest<
  Descriptor extends AgentSdkDescriptor,
  Manifest extends Descriptor & AgentSdkManifest,
>(sdk: AgentSdkDefinition<Descriptor, Manifest>, value: unknown, revision: string): Manifest | null {
  const decoded = sdk.manifestCodec.safeDecode(value);
  return decoded.success
    && decoded.data.data.revision === revision
    && supportsAgentSdkContract(sdk, decoded.data.data.contract)
    ? decoded.data.data
    : null;
}

/** Whether a host name matches the allowlist: exactly, or under a `*.` domain. */
export function agentSdkHostAllowed(hostname: string, allow: readonly string[]): boolean {
  const host = hostname.toLowerCase();
  return allow.some((entry) => (
    entry.startsWith('*.') ? host.endsWith(entry.slice(1)) : host === entry
  ));
}
