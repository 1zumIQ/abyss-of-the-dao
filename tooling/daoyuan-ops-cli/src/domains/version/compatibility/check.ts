import { defineOperation } from '../../../kernel/operation';
import { provisionContext } from '../../../kernel/provision-context';
import { versionCompatibilityCheckContract } from '../contract';
import { summarizeChecks } from '../shared';

/**
 * Fails on mechanical incompatibility. Facts that need judgment pass with
 * `data.reviewPending`; passing their `reviewDigest` back as `--reviewed`
 * accepts exactly those facts and no others.
 */
export default defineOperation(versionCompatibilityCheckContract, async (input, context) => {
  const to = input.card === undefined ? { coreVersion: input.to! } : { cardPath: input.card };
  const report = await context.steps.run('check-compatibility', () => context.subject.provision.checkCompatibility({ from: input.from, to }, provisionContext(context)));
  const artifactPath = await context.artifacts.writeJson('compatibility.json', report);
  const checks = summarizeChecks(report.checks);
  const accepted = report.reviewDigest !== null && input.reviewed === report.reviewDigest;
  const data = {
    from: report.from,
    to: report.to,
    ...checks,
    reviewDigest: report.reviewDigest,
    reviewAccepted: accepted,
    reviewPending: report.reviewDigest !== null && !accepted,
    ...(input.reviewed !== undefined && !accepted && report.reviewDigest !== null
      ? { reviewNote: 'The supplied --reviewed digest does not match the current review facts' }
      : {}),
  };
  if (checks.failed.length > 0) {
    return { status: 'failed', reason: `Incompatible: ${checks.failed.map(({ name, detail }) => `${name}: ${detail}`).join('; ')}`, artifactPath, data };
  }
  return { status: 'passed', artifactPath, data };
});
