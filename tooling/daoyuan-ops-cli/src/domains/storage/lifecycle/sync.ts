import { defineOperation } from '../../../kernel/operation';
import { provisionContext } from '../../../kernel/provision-context';
import { storageLifecycleSyncContract } from '../contract';

export default defineOperation(storageLifecycleSyncContract, async ({ target, apply }, context) => {
  const scriptReview = context.subject.provision;
  const credentials = await context.steps.run('resolve-credentials', () => scriptReview.credentials(target, provisionContext(context)));
  const result = await context.steps.run(apply ? 'apply-lifecycle' : 'plan-lifecycle', () => (
    scriptReview.syncLifecycle({ target, apply, credentials }, provisionContext(context))
  ));
  return { status: 'passed', data: { ...result, applied: result.state === 'applied' } };
});
