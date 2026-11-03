import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { dbEntryContentVerifyContract } from './contract';

export default defineOperation(dbEntryContentVerifyContract, async ({ target }, context) => {
  const backfill = context.subject.provision;
  const environment = await context.steps.run('open-target', () => backfill.environment(target, provisionContext(context)));
  try {
    const verification = await context.steps.run('verify', () => backfill.verify(environment));
    const artifactPath = await context.artifacts.writeJson('entry-content-verification.json', verification);
    return verification.verified
      ? { status: 'passed', artifactPath, data: { target, verification } }
      : { status: 'failed', reason: 'Entry-content conversion is incomplete or inconsistent', artifactPath, data: { target, verification } };
  } finally {
    await backfill.close(environment);
  }
});
