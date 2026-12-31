import { join } from 'node:path';

import { captureCommand, CommandFailed, type CommandEnd } from '@daoyuan/cli/command';
import { safeFailureCode, SYSTEM_ERROR_CODE } from '@daoyuan/cli/failure';
import { blocked, failed, OperationOutcomeError } from '@daoyuan/cli/operation';
import { readSentryUploadConfiguration } from '@daoyuan/cli/sentry';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../kernel/operation';
import { authCheckContract } from './contract';
import { step } from '../../kernel/step';

/** Why a provider is not ready: how its command ended, or its configuration's state. */
type ProviderFailure = CommandEnd | Readonly<{ reason: 'not-configured' }> | Readonly<{ reason: 'unreadable'; errorCode: string }>;

/** The step failure of a provider; only a missing tool or login is the operator's to supply. */
function notReady(provider: string, failure: ProviderFailure, cause: unknown): OperationOutcomeError {
  const settled = failure.reason === 'missing-executable' || failure.reason === 'exited' || failure.reason === 'not-configured';
  return (settled ? blocked : failed)(`${provider} credentials are not ready`, { cause });
}

export default defineOperation(authCheckContract, Effect.fn('ops-cli.auth.check')(function* (_input, context) {
  // The tools' output can echo credentials, so the failures keep only how each command ended.
  const command = (file: string, args: readonly string[]) => captureCommand(file, args, {
    cwd: context.repositoryRoot, environment: context.environment as NodeJS.ProcessEnv, timeoutMs: 15_000, signal: context.signal,
  });
  const checks: Readonly<Record<string, Effect.Effect<unknown, unknown>>> = {
    github: command('gh', ['auth', 'status']),
    // Without `--json`, `whoami` exits 0 when nobody is signed in.
    cloudflare: command(join(context.repositoryRoot, 'apps/wiki/node_modules/.bin/wrangler'), ['whoami', '--json']),
    // One token serves both targets' Sentry projects.
    sentry: portStep(() => readSentryUploadConfiguration(context.repositoryRoot, 'preview', context.environment)),
  };
  const providers: Record<string, boolean> = {};
  const failures: Record<string, ProviderFailure> = {};
  let status: 'blocked' | 'failed' = 'blocked';
  for (const [name, check] of Object.entries(checks)) {
    providers[name] = yield* step(context, name, check.pipe(Effect.mapError((error) => {
      const errorCode = safeFailureCode(error, SYSTEM_ERROR_CODE, '');
      const failure: ProviderFailure = error instanceof CommandFailed
        ? error.end
        : errorCode === '' ? { reason: 'not-configured' } : { reason: 'unreadable', errorCode };
      failures[name] = failure;
      return notReady(name, failure, error);
    }))).pipe(
      Effect.as(true),
      // Every provider is checked; a failure that is no provider's answer still ends the operation.
      Effect.catchIf((error) => error instanceof OperationOutcomeError, (error) => {
        if (error.status === 'failed') status = 'failed';
        return Effect.succeed(false);
      }),
    );
  }
  const missing = Object.keys(failures);
  return missing.length === 0
    ? { status: 'passed', data: { providers } }
    : {
      status,
      reason: `Not ready: ${missing.map((name) => `${name} (${failures[name]!.reason})`).join(', ')}`,
      data: { providers, failures },
    };
}));
