import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { workersBuildCache } from './cache';
import { workersBuildEnvironment } from './environment';

// Every state of each variable the cache selection reads: absent, empty, or set.
const STATES = {
  WORKERS_CI: [undefined, '', '0', '1'],
  TURBO_API: [undefined, '', 'https://cache.example'],
  TURBO_TEAM: [undefined, '', 'workers-team'],
  WORKERS_BUILD_CACHE_TOKEN: [undefined, '', 'cache-token-value'],
  TURBO_REMOTE_CACHE_SIGNATURE_KEY: [undefined, '', 'signature-key-value'],
  // A standard Turbo token a developer or an older branch may export.
  TURBO_TOKEN: [undefined, 'standard-turbo-token'],
} as const;

type Name = keyof typeof STATES;

function* environments(): Generator<Partial<Record<Name, string>>> {
  const names = Object.keys(STATES) as Name[];
  const walk = function* (index: number, current: Partial<Record<Name, string>>): Generator<Partial<Record<Name, string>>> {
    if (index === names.length) {
      yield current;
      return;
    }
    const name = names[index]!;
    for (const value of STATES[name]) {
      yield* walk(index + 1, value === undefined ? current : { ...current, [name]: value });
    }
  };
  yield* walk(0, {});
}

const CREDENTIALS = ['TURBO_API', 'TURBO_TEAM', 'TURBO_TOKEN', 'TURBO_REMOTE_CACHE_SIGNATURE_KEY', 'WORKERS_BUILD_CACHE_TOKEN'];

describe('Workers Builds cache selection', () => {
  it('for every credential state, reads the remote cache only in a fully configured hosted build and passes on no other credential', () => {
    let count = 0;
    for (const variables of environments()) {
      count += 1;
      const source = { NODE_ENV: 'production', PATH: '/usr/bin', ...variables };
      const snapshot = { ...source };
      const { arguments: args, environment } = workersBuildCache(source);
      const hosted = variables.WORKERS_CI === '1' && Boolean(variables.TURBO_API) && Boolean(variables.TURBO_TEAM)
        && Boolean(variables.WORKERS_BUILD_CACHE_TOKEN) && Boolean(variables.TURBO_REMOTE_CACHE_SIGNATURE_KEY);
      const label = JSON.stringify(variables);

      expect(args.filter((argument) => argument.startsWith('--cache=')), label)
        .toEqual([hosted ? '--cache=local:rw,remote:rw' : '--cache=local:rw']);
      expect(environment.WORKERS_BUILD_CACHE_TOKEN, label).toBeUndefined();
      if (hosted) {
        expect(environment, label).toMatchObject({
          TURBO_API: variables.TURBO_API,
          TURBO_TEAM: variables.TURBO_TEAM,
          TURBO_TOKEN: variables.WORKERS_BUILD_CACHE_TOKEN,
          TURBO_REMOTE_CACHE_SIGNATURE_KEY: variables.TURBO_REMOTE_CACHE_SIGNATURE_KEY,
        });
      } else {
        for (const name of CREDENTIALS) expect(environment, label).not.toHaveProperty(name);
      }
      // Unrelated variables pass through; the caller's environment is not changed.
      expect(environment, label).toMatchObject({ NODE_ENV: 'production', PATH: '/usr/bin' });
      expect(source, label).toEqual(snapshot);
    }
    expect(count).toBe(4 * 3 * 3 * 3 * 3 * 2);
  });

  it('removes every application variable a build does not pass explicitly and keeps Wrangler isolated', () => {
    const nameArb = fc.stringMatching(/^[A-Z][A-Z0-9_]{0,10}$/u);
    fc.assert(
      fc.property(
        fc.dictionary(nameArb, fc.string({ maxLength: 8 })),
        fc.uniqueArray(fc.constantFrom('NEXT_PUBLIC_', 'DAOYUAN_', 'WIKI_', 'A'), { maxLength: 3 }),
        fc.dictionary(nameArb, fc.string({ maxLength: 8 })),
        (source, prefixes, input) => {
          const environment = workersBuildEnvironment(source, prefixes, input);
          for (const [name, value] of Object.entries(environment)) {
            if (name === 'CLOUDFLARE_INCLUDE_PROCESS_ENV' || name === 'CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV') continue;
            if (name in input) expect(value).toBe(input[name]);
            else {
              expect(prefixes.some((prefix) => name.startsWith(prefix))).toBe(false);
              expect(value).toBe(source[name]);
            }
          }
          for (const name of Object.keys(source)) {
            if (!prefixes.some((prefix) => name.startsWith(prefix))) expect(name in environment).toBe(true);
          }
          expect(environment).toMatchObject({ CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false', CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false' });
        },
      ),
      { numRuns: 200, seed: 20261228 },
    );
  });
});
