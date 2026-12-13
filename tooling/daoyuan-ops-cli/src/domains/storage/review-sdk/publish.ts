import { defineOperation } from '../../../kernel/operation';
import { provisionContext } from '../../../kernel/provision-context';
import { storageReviewSdkPublishContract } from '../contract';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { step } from '../../../kernel/step';

export default defineOperation(storageReviewSdkPublishContract, Effect.fn('ops-cli.storage.review-sdk.publish')(function* ({ target, commit, apply }, context) {
  const publication = yield* step(context, apply ? 'publish-sdk' : 'plan-sdk', portStep(() => (
    context.subject.provision.publishSdk({ target, commit, apply }, provisionContext(context))
  )));
  return { status: 'passed', data: { target, ...publication } };
}));
