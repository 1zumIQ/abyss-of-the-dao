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

/** One task's SDK in this Worker: its contract and where its published commits live in the private bucket. */
export type WorkshopAgentSdk<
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
export function agentSdkObjectKey(sdk: Pick<WorkshopAgentSdk, 'prefix'>, revision: string, path: string): string {
  return `${sdk.prefix(revision)}${path}`;
}

/**
 * The manifest of a complete publication of an SDK commit, or `null` when none
 * was published, it is unreadable, or it needs another Workshop contract.
 */
export async function readAgentSdkManifest<
  Descriptor extends AgentSdkDescriptor,
  Manifest extends Descriptor & AgentSdkManifest,
>(bucket: R2Bucket, sdk: WorkshopAgentSdk<Descriptor, Manifest>, revision: string): Promise<Manifest | null> {
  const object = await bucket.get(agentSdkObjectKey(sdk, revision, AGENT_SDK_MANIFEST));
  if (object === null) return null;
  return compatibleAgentSdkManifest(sdk.definition, await object.json().catch(() => null), revision);
}

/**
 * The published commit's trusted files, read for an Agent's workspace. A
 * missing commit or file, or instructions too large to send with every model
 * request, throws.
 */
export async function readAgentSdkTrustedFiles<
  Descriptor extends AgentSdkDescriptor,
  Manifest extends Descriptor & AgentSdkManifest,
>(bucket: R2Bucket, sdk: WorkshopAgentSdk<Descriptor, Manifest>, revision: string): Promise<Readonly<{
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
