import {
  agentSdkDescriptorShape,
  agentSdkManifestShape,
  agentSdkRevisionSchema,
  type AgentSdkDefinition,
} from '@daoyuan/agent-runtime/sdk';
import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

const ScriptReviewSdkManifestSchemaVersion = 1 as const;

/**
 * What this Worker provides to the review SDK: the materials layout, the Agent's
 * tools and answer schema, and the sandbox. A publication of another contract is
 * unavailable here, so an SDK commit can require a matching Workshop change.
 */
const SCRIPT_REVIEW_SDK_CONTRACT = 2;

/** The repository's `sdk.json`: the shared fields and the Tavern Helper revision its references pin. */
const scriptReviewSdkDescriptorSchema = z.object({
  contract: agentSdkDescriptorShape.contract,
  tavernHelper: z.object({
    revision: agentSdkRevisionSchema,
    packageVersion: z.string().min(1).max(64),
  }),
  network: agentSdkDescriptorShape.network,
});

const manifestDataSchemaV1 = scriptReviewSdkDescriptorSchema.extend(agentSdkManifestShape);

/** The completeness marker of a published SDK commit. */
export const scriptReviewSdkManifestCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: ScriptReviewSdkManifestSchemaVersion,
  dataSchema: manifestDataSchemaV1,
});

export type ScriptReviewSdkManifestV1 = z.infer<typeof manifestDataSchemaV1>;

/** The review SDK as the shared publication and loading mechanics take it. */
export const scriptReviewSdk = Object.freeze({
  contract: SCRIPT_REVIEW_SDK_CONTRACT,
  previousContracts: [1],
  descriptorSchema: scriptReviewSdkDescriptorSchema,
  manifestCodec: scriptReviewSdkManifestCodec,
}) satisfies AgentSdkDefinition<z.infer<typeof scriptReviewSdkDescriptorSchema>, ScriptReviewSdkManifestV1>;
