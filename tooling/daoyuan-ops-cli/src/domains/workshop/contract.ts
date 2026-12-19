import { switchFlag } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import { WORKSHOP_CHARACTER_POOL_DLC_CORE_VERSIONS } from '@daoyuan/card-data/character-pool-dlc';
import { workshopEntityEntryKindSchemaAt } from '@daoyuan/domain/entry-content';
import { entryIdSchema, packageTitleSchema } from '@daoyuan/domain/mod-content/primitives';
import {
  newPackageLocalNameSchema,
  packageTypeSchemaV1,
} from '@daoyuan/domain/mod-content/manifest';
import { z } from 'zod';

import { defineOperationContract, inCli, inProvision } from '../../kernel/operation';

const draft = z.uuidv7().describe('Workshop draft ID');
const expectedRevision = z.string().regex(/^(?:0|[1-9]\d{0,15})$/u).describe('Exact draft revision to change or submit');
export const WORKSHOP_VALIDATION_WAIT_MS = 300_000;

export const workshopPackageCreateContract = defineOperationContract({
  id: 'workshop.package.create',
  summary: 'Plan creating a package and its initial draft; with --apply, create them with a replayable request ID',
  input: z.strictObject({
    target: targetSchema,
    type: packageTypeSchemaV1.default('mod').describe('Package kind'),
    slug: newPackageLocalNameSchema.describe('Package slug'),
    displayName: packageTitleSchema.describe('Package display name'),
    clientRequestId: z.uuidv7().describe('Stable request ID; reuse it when retrying this creation'),
    apply: switchFlag('Create the package and initial draft'),
  }),
  mutating: true,
  runsIn: inCli(),
  timeoutMs: 60_000,
});

export const workshopDraftGetContract = defineOperationContract({
  id: 'workshop.draft.get',
  summary: 'Read a draft, all entry summaries and optionally one materialized native entry',
  input: z.strictObject({
    target: targetSchema, draft, entryId: entryIdSchema.optional(),
    section: z.enum(['basic', 'relations']).optional().describe('Include an editable section in section.json'),
    diff: switchFlag('Save the bounded diff against the draft release baseline, including counts and truncation, in diff.json'),
    validationFindings: switchFlag('Read all current validation findings and save run identity, revision and pagination evidence in validation-findings.json'),
    scriptReview: switchFlag('Read the submitted draft\'s advisory Script Review report'),
  }),
  mutating: false,
  runsIn: inCli(),
  timeoutMs: 60_000,
});

export const workshopDraftEntryImportContract = defineOperationContract({
  id: 'workshop.draft.entry.import',
  summary: 'Preview a native Worldbook, Regex or Character Script; with --apply, append its entries atomically',
  input: z.strictObject({
    target: targetSchema,
    draft,
    expectedRevision,
    file: z.string().min(1).describe('Native Tavern JSON file, absolute or relative to the repository root'),
    apply: switchFlag('Upload resources and append every imported entry in one draft revision'),
  }),
  mutating: true,
  runsIn: inProvision('workshopAuthoring'),
  timeoutMs: 600_000,
});

export const workshopDraftUpdateContract = defineOperationContract({
  id: 'workshop.draft.update',
  summary: 'Plan replacing a draft basic or relations section from JSON; with --apply, save at the exact revision',
  input: z.strictObject({
    target: targetSchema, draft, expectedRevision,
    section: z.enum(['basic', 'relations']).describe('Draft section to replace'),
    file: z.string().min(1).describe('JSON section value, absolute or relative to the repository root'),
    apply: switchFlag('Save this section at the expected draft revision'),
  }),
  mutating: true,
  runsIn: inProvision('workshopAuthoring'),
  timeoutMs: 60_000,
});

export const workshopDraftResetContract = defineOperationContract({
  id: 'workshop.draft.reset',
  summary: 'Plan restoring a mutable draft to its exact published baseline; with --apply, reset at the expected revision',
  input: z.strictObject({
    target: targetSchema, draft, expectedRevision,
    packageRecordId: z.uuidv7().describe('Exact package record that owns this draft'),
    expectedReleaseId: z.uuidv7().describe('Reviewed published release; must remain this workflow\'s current baseline'),
    apply: switchFlag('Discard draft changes and restore the reviewed release snapshot'),
  }),
  mutating: true, runsIn: inCli(), timeoutMs: 60_000,
});

export const workshopDraftValidateContract = defineOperationContract({
  id: 'workshop.draft.validate',
  summary: 'Read the draft gate; with --apply, start or reuse validation of the current revision and wait',
  input: z.strictObject({ target: targetSchema, draft, apply: switchFlag('Validate the current draft revision') }),
  mutating: true,
  runsIn: inCli(),
  timeoutMs: WORKSHOP_VALIDATION_WAIT_MS + 60_000,
});

export const workshopDraftSubmitContract = defineOperationContract({
  id: 'workshop.draft.submit',
  summary: 'Plan submitting an exact draft revision; with --apply, submit it and return its review page',
  input: z.strictObject({ target: targetSchema, draft, expectedRevision, apply: switchFlag('Submit this draft revision for review') }),
  mutating: true,
  runsIn: inCli(),
  timeoutMs: 360_000,
});

export const workshopDraftEntryConvertContract = defineOperationContract({
  id: 'workshop.draft.entry.convert',
  summary: 'Plan converting a Worldbook or Character entry using Editor defaults; with --apply, save at the exact revision',
  input: z.strictObject({
    target: targetSchema,
    draft,
    entryId: entryIdSchema.describe('Exact entry to convert without renaming or replacing its content'),
    expectedRevision,
    // The conversion command V1 the target receives, whose kinds are entry-content 1 kinds.
    targetType: workshopEntityEntryKindSchemaAt(1).describe('New representation of the existing entry'),
    apply: switchFlag('Convert the entry at the expected draft revision and verify readback'),
  }),
  mutating: true,
  runsIn: inProvision('workshopAuthoring'),
  timeoutMs: 60_000,
});

export const workshopDlcCharacterPoolContract = defineOperationContract({
  id: 'workshop.dlc.character-pool',
  summary: 'Plan aligning an official character-pool DLC draft with one exact core release; with --apply, write its relations and eight replacements at the exact revision',
  input: z.strictObject({
    target: targetSchema, draft, expectedRevision,
    coreVersion: z.enum(WORKSHOP_CHARACTER_POOL_DLC_CORE_VERSIONS).describe('Exact core version; the DLC draft\'s own version must equal it'),
    apply: switchFlag('Write the core dependency and the eight replacements; never validates, submits or publishes'),
  }),
  mutating: true,
  runsIn: inCli(),
  timeoutMs: 120_000,
});
