import type { TavernFixtureProvision } from '@daoyuan/app-manifest/provisions';
import { blocked, failed } from '@daoyuan/cli/operation';

import {
  cleanFixture,
  createFixture,
  FixtureConflictError,
  fixtureStatus,
  planFixtureClean,
  startFixture,
  stopFixture,
} from '../../e2e/character-creator/lifecycle';

/** An occupied port or a different served instance is a conflict the operator resolves, never a retry. */
async function conflicts<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof FixtureConflictError) throw failed(error.message);
    throw error;
  }
}

/** The disposable opening Tavern fixture, for `daoyuan tavern fixture`. */
export const tavernFixture = {
  create: (request, context) => conflicts(() => createFixture(request, {
    readyTimeoutMs: request.readyTimeoutMs,
    signal: context.signal,
    environment: { ...context.environment } as NodeJS.ProcessEnv,
  })),
  start: (request, context) => conflicts(() => startFixture(request.manifestPath, {
    readyTimeoutMs: request.readyTimeoutMs,
    signal: context.signal,
    environment: { ...context.environment } as NodeJS.ProcessEnv,
  })),
  status: async (manifestPath) => {
    try {
      return await fixtureStatus(manifestPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw blocked(`No fixture manifest at ${manifestPath}`, { missing: ['--fixture'], cause: error });
      throw error;
    }
  },
  stop: (manifestPath) => stopFixture(manifestPath),
  planClean: (manifestPath) => planFixtureClean(manifestPath),
  clean: (manifestPath) => cleanFixture(manifestPath),
} satisfies TavernFixtureProvision;
