import 'server-only';

import {
  AGENT_SDK_INSTRUCTIONS,
  agentSdkDescriptorShape,
  agentSdkManifestShape,
  type AgentSdkDefinition,
} from '@daoyuan/agent-runtime/sdk';
import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

/**
 * The Wiki SDK as Workshop takes it: an independent repository of writing
 * rules, templates, examples, evaluation fixtures and the builtin reference
 * files, released by commit. This Worker supplies the source tools, the answer
 * schema, the gate and the sandbox; the contract number names that set, so a
 * commit can require a matching Worker.
 */
const WIKI_SDK_CONTRACT = 3;

/** Where the SDK keeps the builtin reference tree, in the repository and in the sandbox checkout. */
export const WIKI_SDK_REFERENCE_ROOT = 'references/builtin';
/** The tree's own description of its layout, which the Agent reads first. */
const WIKI_SDK_REFERENCE_GUIDE = `${WIKI_SDK_REFERENCE_ROOT}/INDEX.md`;
/** Which entries the tree holds, as the gate reads it to resolve a builtin citation. */
export const WIKI_SDK_REFERENCE_INDEX = `${WIKI_SDK_REFERENCE_ROOT}/index.json`;

/**
 * What the Agent's workspace receives of a commit: the instructions, the
 * writing guides and templates, and the reference tree's two indexes. The
 * reference files themselves, the examples and the evaluation fixtures stay
 * in the archive the sandbox unpacks.
 */
export const WIKI_SDK_TRUSTED_PATHS: readonly string[] = Object.freeze([
  AGENT_SDK_INSTRUCTIONS,
  'guides',
  'templates',
  WIKI_SDK_REFERENCE_GUIDE,
  WIKI_SDK_REFERENCE_INDEX,
]);

/** The repository's `sdk.json`: the shared fields alone. */
const wikiSdkDescriptorSchema = z.object({
  contract: agentSdkDescriptorShape.contract,
  network: agentSdkDescriptorShape.network,
});

const manifestDataSchemaV1 = wikiSdkDescriptorSchema.extend({
  revision: agentSdkManifestShape.revision,
  trusted: agentSdkManifestShape.trusted.refine(
    (paths) => paths.includes(WIKI_SDK_REFERENCE_INDEX),
    { message: 'A Wiki SDK publication carries the builtin reference index' },
  ),
});

/** The completeness marker of a published Wiki SDK commit. */
export const wikiSdkManifestCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: manifestDataSchemaV1,
});

export type WikiSdkManifestV1 = z.infer<typeof manifestDataSchemaV1>;

/** The Wiki SDK as the shared publication and loading mechanics take it. */
export const wikiSdk = Object.freeze({
  contract: WIKI_SDK_CONTRACT,
  previousContracts: [2],
  descriptorSchema: wikiSdkDescriptorSchema,
  manifestCodec: wikiSdkManifestCodec,
}) satisfies AgentSdkDefinition<z.infer<typeof wikiSdkDescriptorSchema>, WikiSdkManifestV1>;
