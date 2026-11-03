import { defineOperation } from '../../../kernel/operation';
import { provisionContext } from '../../../kernel/provision-context';
import { storageCorsSyncContract } from '../contract';

export default defineOperation(storageCorsSyncContract, async ({ target, bucket, apply }, context) => {
  const cors = context.subject.provision;
  const credentials = await context.steps.run('resolve-credentials', () => cors.credentials(target, provisionContext(context)));
  const result = await context.steps.run(apply ? 'apply-cors' : 'plan-cors', () => (
    cors.sync({ target, bucket, apply, credentials }, provisionContext(context))
  ));
  return { status: 'passed', data: { ...result, applied: result.state === 'applied' } };
});
