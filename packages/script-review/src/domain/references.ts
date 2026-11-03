import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

const ScriptReviewSdkManifestSchemaVersion = 1 as const;

/**
 * What this Worker provides to the review SDK: the materials layout, the Agent's
 * tools and answer schema, and the sandbox. A publication of another contract is
 * unavailable here, so an SDK commit can require a matching Workshop change.
 */
export const SCRIPT_REVIEW_SDK_CONTRACT = 1;

/** Uploaded last, so its presence marks a complete publication of that commit. */
export const SCRIPT_REVIEW_SDK_MANIFEST = 'MANIFEST.json';
/** The whole SDK at that commit, which the Agent's sandbox unpacks. */
export const SCRIPT_REVIEW_SDK_ARCHIVE = 'sdk.tar.gz';
/** The Agent's instructions, which the review turn uses as its system prompt. */
export const SCRIPT_REVIEW_SDK_INSTRUCTIONS = 'AGENTS.md';
const SDK_INSTRUCTIONS_MAX_BYTES = 64 * 1024;

/** Whether the instructions are too large to send with every model request. */
export function scriptReviewSdkInstructionsTooLarge(instructions: string): boolean {
  return new TextEncoder().encode(instructions).length > SDK_INSTRUCTIONS_MAX_BYTES;
}

/** One SDK commit, which publications are keyed by and reports record. */
export const scriptReviewSdkRevisionSchema = z.string().regex(/^[0-9a-f]{40}$/u);

/** A host, or `*.` and a domain. A bare `*` is never valid, so the allowlist stays a list. */
const hostSchema = z.string().max(253).regex(/^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/u);

/** The repository's `sdk.json`. */
export const scriptReviewSdkDescriptorSchema = z.object({
  contract: z.number().int().positive(),
  tavernHelper: z.object({
    revision: scriptReviewSdkRevisionSchema,
    packageVersion: z.string().min(1).max(64),
  }),
  network: z.object({ allow: z.array(hostSchema).max(64) }),
});

const trustedPathSchema = z.string().max(512).regex(/^[\w.@/-]+$/u).refine(
  (path) => path.split('/').every((part) => part !== '' && part !== '.' && part !== '..'),
  { message: 'A trusted path stays inside the publication' },
);

const manifestDataSchemaV1 = scriptReviewSdkDescriptorSchema.extend({
  revision: scriptReviewSdkRevisionSchema,
  /** Project-written files uploaded individually for the Agent's review workspace, including its instructions. */
  trusted: z.array(trustedPathSchema).min(1).max(256).refine(
    (paths) => paths.includes(SCRIPT_REVIEW_SDK_INSTRUCTIONS),
    { message: 'A publication carries the Agent instructions' },
  ),
});

/** The completeness marker of a published SDK commit. */
export const scriptReviewSdkManifestCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: ScriptReviewSdkManifestSchemaVersion,
  dataSchema: manifestDataSchemaV1,
});

export type ScriptReviewSdkManifestV1 = z.infer<typeof manifestDataSchemaV1>;

/** Whether a host name matches the allowlist: exactly, or under a `*.` domain. */
export function scriptReviewSdkHostAllowed(hostname: string, allow: readonly string[]): boolean {
  const host = hostname.toLowerCase();
  return allow.some((entry) => (
    entry.startsWith('*.') ? host.endsWith(entry.slice(1)) : host === entry
  ));
}
