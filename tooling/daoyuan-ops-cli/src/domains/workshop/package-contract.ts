import { switchFlag } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import { entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { WORKSHOP_PACKAGE_TYPES } from '@daoyuan/content/workshop-identity';
import * as z from 'zod';

import { defineOperationContract, inCli } from '../../kernel/operation';

export const workshopPackageListContract = defineOperationContract({
  id: 'workshop.package.list',
  summary: 'List published packages, or authoring dashboard packages with their draft and record identities',
  input: z.strictObject({
    target: targetSchema,
    type: z.enum(['all', ...WORKSHOP_PACKAGE_TYPES]).default('all'),
    query: z.string().max(256).optional().describe('Search package names and summaries'),
    all: switchFlag('Read every page instead of the first page'),
    authoring: switchFlag('Read the operator authoring dashboard instead of the public Registry'),
    ownership: z.enum(['mine', 'others']).optional().describe('Authoring dashboard ownership; defaults to mine'),
  }),
  mutating: false,
  runsIn: inCli(),
  timeoutMs: 300_000,
});

export const workshopPackageGetContract = defineOperationContract({
  id: 'workshop.package.get',
  summary: 'Read an exact published release, its entry inventory and bounded relations, with optional README or entry preview',
  input: z.strictObject({
    target: targetSchema,
    package: z.string().min(1).max(256).describe('Published package ID'),
    version: packageVersionSchema.optional().describe('Exact version; defaults to the latest available release'),
    readme: switchFlag('Include the bounded README preview and its truncation state in the artifact'),
    content: switchFlag('Include the complete ReleaseDocument after verifying its signed Registry membership and bytes'),
    entryId: entryIdSchema.optional().describe('Include one published character or Worldbook entry preview in the artifact'),
  }),
  mutating: false,
  runsIn: inCli(),
  timeoutMs: 120_000,
});

export const workshopTargetSearchContract = defineOperationContract({
  id: 'workshop.target.search',
  summary: 'Search live dependency targets, available versions and their known path to core',
  input: z.strictObject({
    target: targetSchema,
    query: z.string().trim().min(2).max(256).describe('Core or package ID/name to find'),
    all: switchFlag('Read every matching target page'),
  }),
  mutating: false, runsIn: inCli(), timeoutMs: 120_000,
});

export const workshopPackageNextVersionContract = defineOperationContract({
  id: 'workshop.package.next-version',
  summary: 'Plan a next-version draft; with --apply, create it using a replayable request ID',
  input: z.strictObject({
    target: targetSchema,
    packageRecordId: z.uuidv7().describe('Workshop package record ID'),
    clientRequestId: z.uuidv7().describe('Stable request ID; reuse it when retrying this creation'),
    apply: switchFlag('Create the next-version draft'),
  }),
  mutating: true,
  runsIn: inCli(),
  timeoutMs: 60_000,
});

export const workshopPackageWithdrawContract = defineOperationContract({
  id: 'workshop.package.withdraw',
  summary: 'Withdraw an exact published package through Workshop moderation',
  input: z.strictObject({
    target: targetSchema,
    package: z.string().min(1).max(256).describe('Exact published package ID'),
    reason: z.string().trim().min(1).max(1_000).describe('Audited withdrawal reason'),
    apply: switchFlag('Withdraw the package'),
  }),
  mutating: true,
  runsIn: inCli(),
  timeoutMs: 120_000,
});
