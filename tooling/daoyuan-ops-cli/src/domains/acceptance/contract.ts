import { switchFlag } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import * as z from 'zod';

import { defineOperationContract, inCli } from '../../kernel/operation';
import { candidateCommitSchema } from '../deploy/contract';
import { acceptanceIdSchema, CHECK_STATUSES, DISPOSITIONS, RESOURCE_KINDS, RESOURCE_TARGETS } from './store';

/**
 * Acceptance run evidence: a local record of one run's candidate, checks and
 * owned resources, its reports, and the cleanup of what it created. Records
 * live under `.daoyuan/acceptance/<id>/`; only `cleanup --apply` writes remotely.
 */
const acceptance = acceptanceIdSchema;
const commit = candidateCommitSchema.describe('Candidate commit SHA');

export const acceptanceStartContract = defineOperationContract({
  id: 'acceptance.start',
  summary: 'Start or reopen an acceptance record for an explicit candidate, target and suites',
  input: z.strictObject({
    acceptance,
    candidate: commit,
    target: targetSchema,
    suite: z.array(z.string().min(1)).optional().describe('Suites this acceptance selects (repeatable)'),
    check: z.array(z.string().min(1)).optional().describe('Further checks to plan by name (repeatable)'),
  }),
  mutating: false,
  runsIn: inCli(),
  timeoutMs: 60_000,
});

export const acceptanceRecordContract = defineOperationContract({
  id: 'acceptance.record',
  summary: 'Record one check attempt: its status, the CLI run behind it, evidence paths or reused evidence',
  input: z.strictObject({
    acceptance,
    check: z.string().min(1).describe('Check name'),
    status: z.enum(CHECK_STATUSES).optional().describe('Check status (default: derived from --run)'),
    run: z.string().regex(/^[\w.-]+$/u).optional().describe('daoyuan run ID whose outcome this attempt records'),
    evidence: z.array(z.string().min(1)).optional().describe('Evidence path (repeatable)'),
    detail: z.string().max(2000).optional().describe('Short explanation'),
    command: z.string().max(500).optional().describe('Exact command or test the check runs'),
    reusedFrom: z.string().max(500).optional().describe('Existing evidence reused instead of rerunning (CI run, earlier record)'),
    reusedIdentity: z.string().max(500).optional().describe('Input/environment identity of the reused evidence'),
  }),
  mutating: false,
  runsIn: inCli(),
  timeoutMs: 60_000,
});

export const acceptanceResourceContract = defineOperationContract({
  id: 'acceptance.resource',
  summary: 'Record a resource this acceptance created, retained or only used, with how to find it',
  input: z.strictObject({
    acceptance,
    kind: z.enum(RESOURCE_KINDS).describe('Resource kind'),
    resourceId: z.string().min(1).max(200).describe('Resource identity (package record ID, fixture instance ID, file name)'),
    target: z.enum(RESOURCE_TARGETS).describe('Where the resource lives'),
    disposition: z.enum(DISPOSITIONS).default('disposable').describe('disposable, retained, audit or shared (not owned)'),
    locator: z.array(z.string().regex(/^[a-z][a-zA-Z]*=.+$/u)).optional()
      .describe('key=value locator (repeatable): draft=<draftId> for packages, fixture=<fixture.json>, path=<file>'),
    note: z.string().max(500).optional().describe('Why it is retained or shared'),
  }),
  mutating: false,
  runsIn: inCli(),
  timeoutMs: 60_000,
});

export const acceptanceReportContract = defineOperationContract({
  id: 'acceptance.report',
  summary: 'Render JSON and Markdown reports from the acceptance record and its referenced runs (read-only)',
  input: z.strictObject({ acceptance }),
  mutating: false,
  runsIn: inCli(),
  timeoutMs: 60_000,
});

export const acceptanceCleanupContract = defineOperationContract({
  id: 'acceptance.cleanup',
  summary: 'Plan cleanup of the resources this acceptance owns; with --apply, clean them and read their state back',
  input: z.strictObject({
    acceptance,
    resource: z.array(z.string().min(1)).optional().describe('Limit to these kind:id resources (repeatable)'),
    apply: switchFlag('Clean the owned disposable resources through their supported operations'),
  }),
  mutating: true,
  runsIn: inCli(),
  timeoutMs: 15 * 60_000,
});
