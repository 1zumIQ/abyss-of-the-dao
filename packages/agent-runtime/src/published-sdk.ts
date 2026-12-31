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
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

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

/** A published SDK commit an Agent cannot start from. */
export class AgentSdkUnavailableError extends Data.TaggedError('AgentSdkUnavailableError')<{
  /** `manifest_unusable`: not JSON, another commit's, or of a contract this version does not serve. */
  readonly reason: 'not_published' | 'manifest_unusable' | 'file_missing' | 'instructions_too_large';
  readonly message: string;
  readonly cause?: unknown;
}> {}

/**
 * The manifest of a complete publication of an SDK commit, or `null` when none
 * was published, it is unreadable, or it needs another contract than this
 * version serves.
 */
export function readAgentSdkManifest<
  Descriptor extends AgentSdkDescriptor,
  Manifest extends Descriptor & AgentSdkManifest,
>(bucket: AgentSdkBucket, sdk: PublishedAgentSdk<Descriptor, Manifest>, revision: string): Promise<Manifest | null> {
  return runPromise(readManifest(bucket, sdk, revision).pipe(
    // The caller only asks whether this version can serve the commit; a failed read still fails.
    Effect.catchIf((error) => error instanceof AgentSdkUnavailableError, () => Effect.succeed(null)),
  ));
}

function readManifest<
  Descriptor extends AgentSdkDescriptor,
  Manifest extends Descriptor & AgentSdkManifest,
>(bucket: AgentSdkBucket, sdk: PublishedAgentSdk<Descriptor, Manifest>, revision: string): Effect.Effect<Manifest, unknown> {
  return Effect.gen(function* () {
    const object = yield* portStep(() => bucket.get(agentSdkObjectKey(sdk, revision, AGENT_SDK_MANIFEST)));
    const message = `The ${sdk.name} commit ${revision} is not available`;
    if (object === null) return yield* new AgentSdkUnavailableError({ reason: 'not_published', message });
    // Malformed JSON is an unusable manifest; a failed read of the body throws, as a failed get() does.
    const value = yield* portStep(() => object.json()).pipe(
      Effect.mapError((cause) => (
        cause instanceof SyntaxError ? new AgentSdkUnavailableError({ reason: 'manifest_unusable', message, cause }) : cause
      )),
    );
    return compatibleAgentSdkManifest(sdk.definition, value, revision)
      ?? (yield* new AgentSdkUnavailableError({ reason: 'manifest_unusable', message }));
  });
}

/**
 * The published commit's trusted files, read for an Agent's workspace. A
 * missing commit or file, or instructions too large to send with every model
 * request, throws.
 */
export function readAgentSdkTrustedFiles<
  Descriptor extends AgentSdkDescriptor,
  Manifest extends Descriptor & AgentSdkManifest,
>(bucket: AgentSdkBucket, sdk: PublishedAgentSdk<Descriptor, Manifest>, revision: string): Promise<Readonly<{
  manifest: Manifest;
  files: readonly Readonly<{ path: string; content: string }>[];
}>> {
  return runPromise(Effect.gen(function* () {
    const manifest = yield* readManifest(bucket, sdk, revision);
    const files = yield* Effect.forEach(manifest.trusted, (path) => Effect.gen(function* () {
      const object = yield* portStep(() => bucket.get(agentSdkObjectKey(sdk, revision, agentWorkspaceRelativePath(path))));
      if (object === null) return yield* new AgentSdkUnavailableError({ reason: 'file_missing', message: `The ${sdk.name} file ${path} is missing` });
      const content = yield* portStep(() => object.text());
      if (path === AGENT_SDK_INSTRUCTIONS && agentSdkInstructionsTooLarge(content)) {
        return yield* new AgentSdkUnavailableError({
          reason: 'instructions_too_large', message: `The ${sdk.name} instructions of ${revision} are too large`,
        });
      }
      return { path, content };
    }), { concurrency: 'unbounded' });
    return { manifest, files };
  }));
}
