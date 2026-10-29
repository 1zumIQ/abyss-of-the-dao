import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

const ScriptReviewReferenceManifestSchemaVersion = 1 as const;

/**
 * The Tavern Helper (JS-Slash-Runner) source the Agent consults, pinned to one
 * upstream commit. Its `src/` and `@types/` trees are uploaded to the private
 * bucket as the `tavern-helper` skill; reports record this revision.
 */
export const SCRIPT_REVIEW_TAVERN_HELPER = Object.freeze({
  skill: 'tavern-helper',
  revision: 'e71c990607f6c92127151b1f8dad6c79fa03966e',
  packageVersion: '4.11.3',
  /** The upstream trees uploaded as skill resources. */
  directories: Object.freeze(['src', '@types'] as const),
});

/** Uploaded last, so its presence marks a complete snapshot of that revision. */
export const SCRIPT_REVIEW_REFERENCE_MANIFEST = 'MANIFEST.json';

/** The `SKILL.md` uploaded with the Tavern Helper snapshot; the Agent finds the source through it. */
export function scriptReviewTavernHelperSkillMarkdown(): string {
  const { skill, revision, packageVersion } = SCRIPT_REVIEW_TAVERN_HELPER;
  return `---
name: ${skill}
description: Tavern Helper (JS-Slash-Runner) ${packageVersion} source and type declarations, to check what a script's Tavern Helper calls really do.
---
# Tavern Helper reference

The JS-Slash-Runner repository at commit ${revision} (package ${packageVersion}), the Tavern
Helper version Workshop scripts run on.

- \`src/\`: the implementation. Trace a function here to learn what it reads, writes and persists.
- \`@types/\`: the declarations scripts are written against. They alone do not establish runtime or
  persistence behaviour.

The files are also in the workspace under \`/workspace/.agents/skills/${skill}/\`, so \`grep\`, \`find\`
and \`read\` work on them. This is upstream code for reference only; nothing here runs.
`;
}

const manifestDataSchemaV1 = z.object({
  skill: z.literal(SCRIPT_REVIEW_TAVERN_HELPER.skill),
  revision: z.string().regex(/^[0-9a-f]{40}$/u),
  packageVersion: z.string().min(1).max(64),
  /** Uploaded resource paths, excluding `SKILL.md` and this manifest. */
  resources: z.array(z.string().min(1).max(512)).min(1).max(2_000),
});

/** The completeness marker of an uploaded Tavern Helper reference snapshot. */
export const scriptReviewReferenceManifestCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: ScriptReviewReferenceManifestSchemaVersion,
  dataSchema: manifestDataSchemaV1,
});

export type ScriptReviewReferenceManifestV1 = z.infer<typeof manifestDataSchemaV1>;
