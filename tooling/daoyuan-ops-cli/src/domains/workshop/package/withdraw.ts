import { v7 as uuidV7 } from 'uuid';
import * as Effect from 'effect/Effect';

import { failed } from '@daoyuan/cli/operation';
import { defineOperation } from '../../../kernel/operation';
import { step } from '../../../kernel/step';
import { workshopPackageWithdrawContract } from '../package-contract';
import { readPackageGovernance, withdrawPackage } from '../package-client';
import { operatorClient } from '../../auth/operator-client';

export default defineOperation(workshopPackageWithdrawContract, Effect.fn('ops-cli.workshop.package.withdraw')(function* (input, context) {
  const client = yield* operatorClient(input.target, context);
  const before = yield* step(context, 'read-package-governance', readPackageGovernance(client, input.package));
  const report = {
    target: input.target, package: input.package, packageRecordId: before.packageRecordId,
    availability: before.availability, availabilityRevision: before.availabilityRevision,
    availabilityUpdatedAt: before.availabilityUpdatedAt,
  };
  if (before.availability === 'withdrawn') {
    context.steps.skip('withdraw-package', 'The package is already withdrawn');
    return { status: 'passed', data: { ...report, applied: false, changed: false } };
  }
  if (!input.apply) {
    context.steps.skip('withdraw-package', 'Plan only: rerun with --apply to withdraw the package');
    return { status: 'passed', data: { ...report, applied: false, changed: false } };
  }
  const mutation = yield* step(context, 'withdraw-package', withdrawPackage(client, {
    packageRecordId: before.packageRecordId, availabilityRevision: before.availabilityRevision,
    availabilityUpdatedAt: before.availabilityUpdatedAt, mutationId: uuidV7(), reason: input.reason,
  }));
  if (mutation.state.packageId !== input.package || mutation.state.availability !== 'withdrawn') {
    return yield* Effect.fail(failed(`Withdrawal of ${input.package} was not confirmed by the mutation response`));
  }
  const after = yield* step(context, 'read-back-package-governance', readPackageGovernance(client, input.package));
  if (after.availability !== 'withdrawn') return yield* Effect.fail(failed(`Package ${input.package} is still available after withdrawal`));
  return { status: 'passed', data: {
    ...report, applied: true, changed: mutation.changed,
    availability: after.availability, availabilityRevision: after.availabilityRevision,
    availabilityUpdatedAt: after.availabilityUpdatedAt,
  } };
}));
