import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { dbGrantRoleContract } from './contract';

export default defineOperation(dbGrantRoleContract, async ({ target, publisherId, role, apply }, context) => {
  const identity = context.subject.provision;
  const environment = await context.steps.run('resolve-connection', () => (
    identity.environment(target, role === 'admin' ? 'grant-admin' : 'grant-moderator', provisionContext(context))
  ));
  await context.steps.run('check-read-write-target', () => identity.checkTarget(target, environment));
  const outcome = await context.steps.run(apply ? 'apply-grant' : 'plan-grant', () => (
    identity.grantRole({ target, publisherId, role, apply }, environment)
  ));
  return { status: 'passed', data: { target, ...outcome, applied: outcome.mode === 'applied' } };
});
