import { failed } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { verifySmokeRevalidationContract } from './contract';
import { step } from '../../kernel/step';

export default defineOperation(verifySmokeRevalidationContract, Effect.fn('ops-cli.verify.smoke-revalidation')(function* (input, context) {
  const smoke = context.subject.provision;
  const command = yield* step(context, 'validate-input', Effect.try({
    try: () => smoke.command(input),
    catch: (error) => failed(error instanceof Error ? error.message : 'Invalid revalidation smoke input'),
  }));
  const prepared = yield* step(context, 'prepare-trigger', portStep(() => smoke.prepare(command, provisionContext(context))));
  const results = yield* step(context, 'probe-revalidation', portStep(() => smoke.run(prepared)));
  return {
    status: 'passed',
    data: { target: command.target, trigger: command.message.kind, ...results },
  };
}));
