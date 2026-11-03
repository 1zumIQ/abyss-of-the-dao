import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { dbBootstrapAdminContract } from './contract';

export default defineOperation(dbBootstrapAdminContract, async ({ target, publisherId, apply }, context) => {
  const identity = context.subject.provision;
  const environment = await context.steps.run('resolve-connection', () => (
    identity.environment(target, 'bootstrap-admin', provisionContext(context))
  ));
  await context.steps.run('check-read-write-target', () => identity.checkTarget(target, environment));
  const result = await context.steps.run(apply ? 'apply-bootstrap' : 'plan-bootstrap', () => (
    identity.bootstrapAdmin({ target, publisherId, apply }, environment)
  ));
  return { status: 'passed', data: { target, ...result } };
});
