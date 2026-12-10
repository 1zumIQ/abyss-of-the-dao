import 'server-only';

import {
  AGENT_SDK_INSTRUCTIONS,
  AGENT_SDK_MANIFEST,
  agentSdkInstructionsTooLarge,
  compatibleAgentSdkManifest,
  type AgentSdkDefinition,
  type AgentSdkDescriptor,
  type AgentSdkManifest,
} from '@daoyuan/agent-runtime/sdk';
import { agentWorkspaceRelativePath } from '@daoyuan/agent-runtime/workspace';

/**
 * The private bucket holding the published SDK commits, as an R2 binding
 * reads them.
 */
export type AgentSdkBucket = Readonly<{
  get(key: string): Promise<Readonly<{ text(): Promise<string>; json(): Promise<unknown> }> | null>;
}>;

/** One task's SDK: its contract and where the App keeps its published commits in the private bucket. */
export type PublishedAgentSdk<
  Descriptor extends AgentSdkDescriptor = AgentSdkDescriptor,
  Manifest extends Descriptor & AgentSdkManifest = Descriptor & AgentSdkManifest,
> = Readonly<{
  /** Names the SDK in errors. */
  name: string;
  definition: AgentSdkDefinition<Descriptor, Manifest>;
  /** The private object prefix of one published commit. */
  prefix(revision: string): string;
}>;

/** The private key of one object of a published SDK commit. */
export function agentSdkObjectKey(sdk: Pick<PublishedAgentSdk, 'prefix'>, revision: string, path: string): string {
  return `${sdk.prefix(revision)}${path}`;
}

/**
 * The manifest of a complete publication of an SDK commit, or `null` when none
 * was published, it is unreadable, or it needs another contract than this
 * version serves.
 */
export async function readAgentSdkManifest<
  Descriptor extends AgentSdkDescriptor,
  Manifest extends Descriptor & AgentSdkManifest,
>(bucket: AgentSdkBucket, sdk: PublishedAgentSdk<Descriptor, Manifest>, revision: string): Promise<Manifest | null> {
  const object = await bucket.get(agentSdkObjectKey(sdk, revision, AGENT_SDK_MANIFEST));
  if (object === null) return null;
  // Malformed JSON is an unreadable manifest; a failed read of the body throws, as a failed get() does.
  const value = await object.json().catch((error: unknown) => {
    if (error instanceof SyntaxError) return null;
    throw error;
  });
  return compatibleAgentSdkManifest(sdk.definition, value, revision);
}

/**
 * The published commit's trusted files, read for an Agent's workspace. A
 * missing commit or file, or instructions too large to send with every model
 * request, throws.
 */
export async function readAgentSdkTrustedFiles<
  Descriptor extends AgentSdkDescriptor,
  Manifest extends Descriptor & AgentSdkManifest,
>(bucket: AgentSdkBucket, sdk: PublishedAgentSdk<Descriptor, Manifest>, revision: string): Promise<Readonly<{
  manifest: Manifest;
  files: readonly Readonly<{ path: string; content: string }>[];
}>> {
  const manifest = await readAgentSdkManifest(bucket, sdk, revision);
  if (manifest === null) throw new Error(`The ${sdk.name} commit ${revision} is not available`);
  const files = await Promise.all(manifest.trusted.map(async (path) => {
    const object = await bucket.get(agentSdkObjectKey(sdk, revision, agentWorkspaceRelativePath(path)));
    if (object === null) throw new Error(`The ${sdk.name} file ${path} is missing`);
    const content = await object.text();
    if (path === AGENT_SDK_INSTRUCTIONS && agentSdkInstructionsTooLarge(content)) {
      throw new Error(`The ${sdk.name} instructions of ${revision} are too large`);
    }
    return { path, content };
  }));
  return { manifest, files };
}
