import { failed } from '@daoyuan/cli/operation';

import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { verifySmokeRevalidationContract } from './contract';

export default defineOperation(verifySmokeRevalidationContract, async (input, context) => {
  const smoke = context.subject.provision;
  const command = await context.steps.run('validate-input', async () => {
    try {
      return smoke.command(input);
    } catch (error) {
      throw failed(error instanceof Error ? error.message : 'Invalid revalidation smoke input');
    }
  });
  const prepared = await context.steps.run('prepare-trigger', () => smoke.prepare(command, provisionContext(context)));
  const results = await context.steps.run('probe-revalidation', () => smoke.run(prepared));
  return {
    status: 'passed',
    data: { target: command.target, trigger: command.message.kind, ...results },
  };
});
