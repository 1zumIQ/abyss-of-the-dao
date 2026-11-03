import { defineOperationContract, switchFlag } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import { z } from 'zod';

import { implementedBy } from '../owners';

/** A Worker or browser build UUID, or a Scripts release ID (`<yyyymmddhhmmss>-<sha>`). */
const sentryReleaseVersionSchema = z.union([z.uuid(), z.string().regex(/^\d{14}-[0-9a-f]{7,40}$/u)]);
const sentryReleaseCommitSchema = z.string().regex(/^[0-9a-f]{40}$/u);
const sentryReleaseDeployedAtSchema = z.iso.datetime({ offset: true });

export const wikiSentryReconcileContract = defineOperationContract({
  id: 'wiki.sentry.reconcile',
  summary: 'Record an already deployed release, its commit and deployment time in Sentry',
  input: z.strictObject({
    target: targetSchema,
    version: sentryReleaseVersionSchema.describe('Deployed Worker/browser version UUID or Scripts release ID'),
    commit: sentryReleaseCommitSchema.describe('Deployed 40-character commit SHA'),
    deployedAt: sentryReleaseDeployedAtSchema.describe('Original deployment time (ISO 8601)'),
    apply: switchFlag('Write the release, commits and deploy to Sentry'),
  }),
  mutating: true,
  runtime: implementedBy('wiki', ['sentry', 'reconcile']),
  timeoutMs: 300_000,
});
