import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { blocked } from '@daoyuan/cli/operation';
import { readSentryUploadConfiguration } from '@daoyuan/cli/sentry';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../kernel/operation';
import { authCheckContract } from './contract';
import { step } from '../../kernel/step';

const run = promisify(execFile);

export default defineOperation(authCheckContract, Effect.fn('ops-cli.auth.check')(function* (_input, context) {
  const options = { cwd: context.repositoryRoot, env: { ...context.environment }, timeout: 15_000, signal: context.signal };
  const checks: Readonly<Record<string, () => Promise<unknown>>> = {
    github: () => run('gh', ['auth', 'status'], options),
    cloudflare: () => run(join(context.repositoryRoot, 'apps/wiki/node_modules/.bin/wrangler'), ['whoami'], options),
    // One token serves both targets' Sentry projects.
    sentry: () => readSentryUploadConfiguration(context.repositoryRoot, 'preview', context.environment),
  };
  const providers: Record<string, boolean> = {};
  for (const [name, check] of Object.entries(checks)) {
    providers[name] = yield* step(context, name, portStep(check).pipe(
      // oxlint-disable-next-line daoyuan-errors/map-error-keeps-cause -- provider output can echo credentials; the run log keeps the tool's own output.
      Effect.mapError(() => blocked(`${name} credentials are not ready`)),
    )).pipe(Effect.as(true), Effect.catch(() => Effect.succeed(false)));
  }
  const missing = Object.keys(providers).filter((name) => !providers[name]);
  return missing.length === 0
    ? { status: 'passed', data: { providers } }
    : { status: 'blocked', reason: `Not ready: ${missing.join(', ')}`, data: { providers } };
}));
