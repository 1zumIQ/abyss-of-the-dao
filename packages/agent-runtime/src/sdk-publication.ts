import {
  AGENT_SDK_ARCHIVE,
  AGENT_SDK_DESCRIPTOR,
  AGENT_SDK_INSTRUCTIONS,
  AGENT_SDK_MANIFEST,
  agentSdkInstructionsTooLarge,
  supportsAgentSdkContract,
  type AgentSdkDefinition,
  type AgentSdkDescriptor,
  type AgentSdkManifest,
} from '@daoyuan/agent-runtime/sdk';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

/** What a plan or publication covers. */
export type AgentSdkPublication = Readonly<{
  revision: string;
  bucket: string;
  prefix: string;
  trustedFiles: number;
  applied: boolean;
}>;

/** One object of the publication: its key and its local file. */
export type AgentSdkObject = Readonly<{ key: string; file: string }>;

export type AgentSdkPublishDependencies = Readonly<{
  /** The full commit, once it is known to be on the repository's main branch; otherwise throws. */
  resolveCommit(commit: string): Promise<string>;
  readFileAtCommit(commit: string, path: string): Promise<string>;
  /** Tracked files of the commit under the SDK's trusted paths. */
  listTrusted(commit: string): Promise<readonly string[]>;
  /** Writes the commit's archive and trusted files locally. */
  exportCommit(commit: string, trusted: readonly string[]): Promise<Readonly<{
    archive: string;
    trusted: readonly Readonly<{ path: string; file: string }>[];
  }>>;
  /** Writes every object, then the manifest last, which marks the publication complete. */
  upload(objects: readonly AgentSdkObject[], manifest: AgentSdkObject): Promise<void>;
  writeTemporary(name: string, content: string): Promise<string>;
  log(message: string): void;
}>;

/**
 * Publishes one SDK commit to a deployment's private bucket. Nothing reads it
 * until an operator names it as the task's `sdk_revision` setting, and its
 * objects are never replaced by another commit. Without `apply` it only
 * reports what it would upload.
 */
export function publishAgentSdk<
  Descriptor extends AgentSdkDescriptor,
  Manifest extends Descriptor & AgentSdkManifest,
>(
  input: Readonly<{
    sdk: AgentSdkDefinition<Descriptor, Manifest>;
    /** The deployment the bucket belongs to, as the log names it. */
    target: string;
    bucket: string;
    /** The object prefix of a commit's publication. */
    prefix(revision: string): string;
    commit: string;
    apply: boolean;
  }>,
  dependencies: AgentSdkPublishDependencies,
): Promise<AgentSdkPublication> {
  return runPromise(Effect.gen(function* () {
    const { sdk, target, bucket, apply } = input;
    const revision = yield* awaitPort(dependencies.resolveCommit(input.commit));
    const descriptor = sdk.descriptorSchema.parse(
      JSON.parse((yield* awaitPort(dependencies.readFileAtCommit(revision, AGENT_SDK_DESCRIPTOR)))),
    );
    if (!supportsAgentSdkContract(sdk, descriptor.contract)) {
      throw new Error(`Commit ${revision} needs Workshop contract ${descriptor.contract}; this Workshop provides ${sdk.contract}`);
    }
    if (agentSdkInstructionsTooLarge((yield* awaitPort(dependencies.readFileAtCommit(revision, AGENT_SDK_INSTRUCTIONS))))) {
      throw new Error(`${AGENT_SDK_INSTRUCTIONS} is too large`);
    }
    const trusted = [...(yield* awaitPort(dependencies.listTrusted(revision)))].sort();
    const manifest = sdk.manifestCodec.encode({ ...descriptor, revision, trusted } as unknown as Manifest);

    const prefix = input.prefix(revision);
    dependencies.log(`${apply ? 'PUBLISH' : 'PLAN'} ${target}: the archive and ${trusted.length} trusted files to ${bucket}/${prefix}`);
    const publication = { revision, bucket, prefix, trustedFiles: trusted.length };
    if (!apply) {
      dependencies.log('Dry run only. Re-run with --apply after remote-write authorization.');
      return { ...publication, applied: false };
    }
    const exported = yield* awaitPort(dependencies.exportCommit(revision, trusted));
    yield* awaitPort(dependencies.upload(
      [
        { key: `${prefix}${AGENT_SDK_ARCHIVE}`, file: exported.archive },
        ...exported.trusted.map(({ path, file }) => ({ key: `${prefix}${path}`, file })),
      ],
      {
        key: `${prefix}${AGENT_SDK_MANIFEST}`,
        file: (yield* awaitPort(dependencies.writeTemporary(AGENT_SDK_MANIFEST, `${JSON.stringify(manifest)}\n`))),
      },
    ));
    dependencies.log(`PUBLISHED ${target}: ${bucket}/${prefix}${AGENT_SDK_MANIFEST}. Set sdk_revision to ${revision} to use it.`);
    return { ...publication, applied: true };
  }));
}
