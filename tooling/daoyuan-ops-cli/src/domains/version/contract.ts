import { switchFlag } from '@daoyuan/cli/operation';
import { cardComponentProfileSchema, cardCoreVersionSchema, seriesKeySchema } from '@daoyuan/content/versioning/card-identity';
import * as z from 'zod';

import { defineOperationContract, inCli, inProvision } from '../../kernel/operation';

/**
 * Game version maintenance: exact card inputs, registration, image snapshots,
 * summaries, generation, builds and validation, each one command, and
 * `version bump`, which runs them in dependency order. Contracts only, so
 * `--help` loads no catalog or card graph. Nothing here pushes, deploys,
 * publishes, uploads to R2 or calls a summary provider implicitly.
 */
const catalog = inProvision('catalogVersions');
const cards = inProvision('cardVersions');

const coreVersion = cardCoreVersionSchema;
const series = seriesKeySchema;
const card = z.string().min(1).describe('PNG or JSON card, absolute or relative to the repository root');
const reviewed = z.string().regex(/^sha256:[0-9a-f]{64}$/u).optional()
  .describe('The reviewDigest of compatibility facts a maintainer has reviewed and accepts');

function exactlyOneTarget(input: Readonly<{ to?: string; card?: string }>, context: z.RefinementCtx) {
  if ((input.to === undefined) === (input.card === undefined)) {
    context.addIssue({ code: 'custom', path: ['to'], message: 'Pass either --to <version> or --card <path>' });
  }
}

const comparison = {
  from: coreVersion.describe('Registered exact card the new card is compared with'),
  to: coreVersion.optional().describe('Extracted exact version to compare'),
  card: card.optional(),
};

export const versionInspectContract = defineOperationContract({
  id: 'version.inspect',
  summary: 'Inspect a PNG or JSON card: digests, PNG CRCs, chara/ccv3 agreement and identity, without executing its content',
  input: z.strictObject({ card }),
  mutating: false,
  runsIn: catalog,
  timeoutMs: 120_000,
});

export const versionExtractContract = defineOperationContract({
  id: 'version.extract',
  summary: 'Save a card\'s exact source bytes and metadata-free cover with provenance; never overwrites an existing exact source',
  input: z.strictObject({
    card,
    version: coreVersion.describe('Exact version the card is'),
    series: series.optional().describe('Series whose cover it supplies (default vMAJORMINOR)'),
    apply: switchFlag('Write the source and cover'),
  }),
  mutating: true,
  runsIn: catalog,
  timeoutMs: 120_000,
});

export const versionDiffContract = defineOperationContract({
  id: 'version.diff',
  summary: 'Compare two exact sources: Worldbook IDs/names/content/settings, Regex UUIDs/names/content, source scripts and card fields',
  input: z.strictObject(comparison).superRefine(exactlyOneTarget),
  mutating: false,
  runsIn: catalog,
  timeoutMs: 120_000,
});

export const versionCompatibilityCheckContract = defineOperationContract({
  id: 'version.compatibility.check',
  summary: 'Check inherited identities, character-pool injection, opening data and runtime assumptions; separate mechanical evidence from review',
  input: z.strictObject({ ...comparison, reviewed }).superRefine(exactlyOneTarget),
  mutating: false,
  runsIn: cards,
  timeoutMs: 300_000,
});

const capability = z.enum(['true', 'false']).optional();

export const versionRegisterContract = defineOperationContract({
  id: 'version.register',
  summary: 'Register an extracted exact card in VERSION_DEFINITIONS (identity, series selection, ancestry, capabilities); reruns are no-ops',
  input: z.strictObject({
    version: coreVersion.describe('Extracted exact version to register'),
    from: coreVersion.optional().describe('Registered card whose reviewed profile and capabilities it inherits'),
    series: series.optional().describe('Series key (default vMAJORMINOR); a new key registers a new series'),
    label: z.string().min(1).optional().describe('Label of a new series (default MAJOR.MINOR)'),
    formalName: z.string().min(1).optional()
      .describe('Formal name; must equal the source data.name (the default), and lets a plan precede extraction'),
    aliases: z.array(z.string().min(1)).optional().describe('Additional exact names'),
    profile: cardComponentProfileSchema.optional().describe('Reviewed Manifest component profile (default: inherited)'),
    inheritsFrom: coreVersion.optional().describe('Reviewed identity ancestor (default: --from)'),
    characterPools: capability.describe('Reviewed character-pool capability (default: inherited)'),
    opening: capability.describe('Reviewed opening capability (default: inherited)'),
    keepSelection: switchFlag('Keep the series selection instead of advancing it to this card'),
    publish: switchFlag('Add the series to the published Wiki versions'),
    default: switchFlag('Make the series the Wiki default'),
    termIndexLatest: switchFlag('Make the series the Term Widget latest'),
    apply: switchFlag('Write VERSION_DEFINITIONS'),
  }),
  mutating: true,
  runsIn: catalog,
  timeoutMs: 120_000,
});

export const versionImagesRefreshContract = defineOperationContract({
  id: 'version.images.refresh',
  summary: 'Compare a candidate ImageIndex snapshot with a series\' images.json and record its revision; reports image sources needing sync',
  input: z.strictObject({
    series,
    file: z.string().min(1).optional().describe('Local ImageIndex v2 file, absolute or relative to the repository root'),
    fetch: switchFlag('Download the snapshot at --revision from the registered upstream repository'),
    revision: z.string().regex(/^[0-9a-f]{40}$/u).optional().describe('Upstream commit the snapshot comes from'),
    apply: switchFlag('Write images.json'),
  }).superRefine((input, context) => {
    if (Boolean(input.file) === input.fetch) context.addIssue({ code: 'custom', path: ['file'], message: 'Pass either --file or --fetch' });
    if (input.fetch && !input.revision) context.addIssue({ code: 'custom', path: ['revision'], message: '--fetch requires --revision' });
  }),
  mutating: true,
  runsIn: catalog,
  timeoutMs: 300_000,
});

const summaryScope = {
  series,
  records: z.array(z.string().min(1)).optional().describe('Limit to these term record IDs (for example character:苏灿灿)'),
};

export const versionSummariesPlanContract = defineOperationContract({
  id: 'version.summaries.plan',
  summary: 'Identify stale and new term summaries of a series and which reviewed records are reused (read-only)',
  input: z.strictObject(summaryScope),
  mutating: false,
  runsIn: catalog,
  timeoutMs: 1_800_000,
});

export const versionSummariesUpdateContract = defineOperationContract({
  id: 'version.summaries.update',
  summary: 'Reuse unchanged reviewed summaries and apply reviewed edits; a paid provider generates only with --llm',
  input: z.strictObject({
    ...summaryScope,
    reviewed: z.string().min(1).optional().describe('JSON file mapping record IDs to reviewed summaries'),
    llm: switchFlag('Generate pending summaries with the configured external provider (paid; needs explicit authorization)'),
    apply: switchFlag('Write the series term-summaries.json'),
  }),
  mutating: true,
  runsIn: catalog,
  timeoutMs: 3_600_000,
});

export const versionGenerateContract = defineOperationContract({
  id: 'version.generate',
  summary: 'Generate Manifests, lazy loaders, character pools and opening projections; refuses to rewrite historical Manifests',
  input: z.strictObject({
    allowHistorical: z.array(coreVersion).optional().describe('Reviewed exact versions whose existing Manifest may change'),
    apply: switchFlag('Write the generated artifacts'),
  }),
  mutating: true,
  runsIn: cards,
  timeoutMs: 600_000,
});

export const versionBuildContract = defineOperationContract({
  id: 'version.build',
  summary: 'Build catalog, search, term-index and Modal data through their owners from committed inputs',
  input: z.strictObject({ apply: switchFlag('Run the builds and write generated data') }),
  mutating: true,
  runsIn: catalog,
  timeoutMs: 1_800_000,
});

export const versionValidateContract = defineOperationContract({
  id: 'version.validate',
  summary: 'Check registration, generated freshness, historical stability and the selected card\'s behavior; lists wider gates',
  input: z.strictObject({ version: coreVersion.optional().describe('Exact card whose Manifest, pools and opening to check') }),
  mutating: false,
  runsIn: cards,
  timeoutMs: 600_000,
});

export const versionBumpContract = defineOperationContract({
  id: 'version.bump',
  summary: 'Advance a series to a patch card: inspect, extract, diff, compatibility, register, generate, summaries, build, validate',
  input: z.strictObject({
    from: coreVersion.describe('Registered card the patch follows'),
    to: coreVersion.describe('Exact version of the supplied card'),
    card,
    series: series.optional().describe('Series key (default vMAJORMINOR)'),
    reviewed,
    images: z.string().min(1).optional().describe('Candidate ImageIndex snapshot to refresh images.json from'),
    imagesRevision: z.string().regex(/^[0-9a-f]{40}$/u).optional().describe('Upstream commit of --images'),
    apply: switchFlag('Perform the local maintenance'),
  }),
  mutating: true,
  runsIn: inCli(),
  timeoutMs: 7_200_000,
});
