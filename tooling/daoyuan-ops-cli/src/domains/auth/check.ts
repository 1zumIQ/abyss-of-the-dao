import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { blocked } from '@daoyuan/cli/operation';
import { readSentryUploadConfiguration } from '@daoyuan/cli/sentry';

import { defineOperation } from '../../kernel/operation';
import { authCheckContract } from './contract';

const run = promisify(execFile);

export default defineOperation(authCheckContract, async (_input, context) => {
  const options = { cwd: context.repositoryRoot, env: { ...context.environment }, timeout: 15_000, signal: context.signal };
  const checks: Readonly<Record<string, () => Promise<unknown>>> = {
    github: () => run('gh', ['auth', 'status'], options),
    cloudflare: () => run(join(context.repositoryRoot, 'apps/wiki/node_modules/.bin/wrangler'), ['whoami'], options),
    // One token serves both targets' Sentry projects.
    sentry: () => readSentryUploadConfiguration(context.repositoryRoot, 'preview', context.environment),
  };
  const providers: Record<string, boolean> = {};
  for (const [name, check] of Object.entries(checks)) {
    try {
      await context.steps.run(name, async () => {
        try {
          await check();
        } catch {
          // Provider output can echo credentials; the run log keeps the tool's own output.
          throw blocked(`${name} credentials are not ready`);
        }
      });
      providers[name] = true;
    } catch {
      providers[name] = false;
    }
  }
  const missing = Object.keys(providers).filter((name) => !providers[name]);
  return missing.length === 0
    ? { status: 'passed', data: { providers } }
    : { status: 'blocked', reason: `Not ready: ${missing.join(', ')}`, data: { providers } };
});
