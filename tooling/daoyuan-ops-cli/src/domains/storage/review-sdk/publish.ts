import { defineOperation } from '../../../kernel/operation';
import { provisionContext } from '../../../kernel/provision-context';
import { storageReviewSdkPublishContract } from '../contract';

export default defineOperation(storageReviewSdkPublishContract, async ({ target, commit, apply }, context) => {
  const publication = await context.steps.run(apply ? 'publish-sdk' : 'plan-sdk', () => (
    context.subject.provision.publishSdk({ target, commit, apply }, provisionContext(context))
  ));
  return { status: 'passed', data: { target, ...publication } };
});
