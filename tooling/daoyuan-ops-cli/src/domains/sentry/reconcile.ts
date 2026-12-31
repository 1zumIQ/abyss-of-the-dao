import { blocked } from '@daoyuan/cli/operation';
import { readSentryUploadConfiguration, recordSentryRelease } from '@daoyuan/cli/sentry';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../kernel/operation';
import { sentryReconcileContract } from './contract';
import { step } from '../../kernel/step';

/**
 * Plans, or with `apply` records, one already deployed release. The dry run
 * also resolves the Sentry credential, so a passing plan means `--apply` can write.
 */
export default defineOperation(sentryReconcileContract, Effect.fn('ops-cli.sentry.reconcile')(function* (input, context) {
  const configuration = yield* step(context, 'resolve-credentials', portStep(() => (
    readSentryUploadConfiguration(context.repositoryRoot, input.target, context.environment)
  )).pipe(Effect.mapError((cause) => blocked('Sentry credentials are not configured (SENTRY_AUTH_TOKEN or .env.sentry-build-plugin)', {
    missing: ['SENTRY_AUTH_TOKEN'],
    cause,
  }))));
  const deployedAt = new Date(input.deployedAt);
  const result = { target: input.target, version: input.version, commit: input.commit, deployedAt: deployedAt.toISOString() };
  yield* step(context, input.apply ? 'apply-release' : 'plan-release', Effect.gen(function* () {
    // A dry run writes nothing to Sentry.
    if (input.apply) {
      yield* awaitPort(recordSentryRelease(configuration, input.version, input.target, { commit: input.commit, deployedAt }));
    }
  }));
  return {
    status: 'passed',
    data: { ...result, applied: input.apply, organization: configuration.org, project: configuration.project },
  };
}));
