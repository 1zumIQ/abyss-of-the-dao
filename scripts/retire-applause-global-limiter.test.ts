/**
 * @jest-environment node
 */

import {
  parseApplauseGlobalLimiterMigrationArgs,
  runApplauseGlobalLimiterMigration,
  type ApplauseGlobalLimiterMigrationDependencies,
} from './retire-applause-global-limiter';
import { APPLAUSE_LEGACY_GLOBAL_LIMITER_RETIREMENT_SENTINEL } from '../src/server/applause/redis/legacy-global-limiter';

const INVALID_ARGS: readonly (readonly [readonly string[]])[] = [
  [[]],
  [['--environment']],
  [['--environment', 'invalid']],
  [['--environment', 'preview', '--environment', 'production']],
  [['--apply', '--apply', '--environment', 'preview']],
  [['--unknown', 'preview']],
];

function dependencies(current: {
  value?: unknown;
  pttl?: number;
} = {}): {
  value: ApplauseGlobalLimiterMigrationDependencies;
  inspect: jest.Mock;
  retire: jest.Mock;
  log: jest.Mock;
} {
  const inspect = jest.fn(async () => ({
    value: current.value ?? null,
    pttl: current.pttl ?? -2,
  }));
  const retire = jest.fn(async (environment) => ({
    key: `applause:v2:${environment}:rl:global`,
    value: APPLAUSE_LEGACY_GLOBAL_LIMITER_RETIREMENT_SENTINEL,
    pttl: -1 as const,
  }));
  const log = jest.fn();
  return { value: { inspect, retire, log }, inspect, retire, log };
}

describe('retire applause global limiter CLI', () => {
  it('parses an explicit environment and keeps dry-run as the default', () => {
    expect(parseApplauseGlobalLimiterMigrationArgs(['--environment', 'preview'])).toEqual({
      apply: false,
      environment: 'preview',
    });
    expect(parseApplauseGlobalLimiterMigrationArgs([
      '--apply', '--environment', 'production',
    ])).toEqual({ apply: true, environment: 'production' });
  });

  it.each(INVALID_ARGS)('rejects ambiguous arguments: %j', (args) => {
    expect(() => parseApplauseGlobalLimiterMigrationArgs(args)).toThrow(
      'Usage: pnpm migrate:applause:global-limiter',
    );
  });

  it('keeps the default command read-only and reports an absent fence', async () => {
    const deps = dependencies();

    await runApplauseGlobalLimiterMigration(
      { apply: false, environment: 'preview' },
      deps.value,
    );

    expect(deps.inspect).toHaveBeenCalledWith('applause:v2:preview:rl:global');
    expect(deps.retire).not.toHaveBeenCalled();
    expect(deps.log).toHaveBeenCalledWith(expect.stringContaining('requires apply'));
  });

  it('recognizes an already active permanent fence without rewriting it', async () => {
    const deps = dependencies({
      value: APPLAUSE_LEGACY_GLOBAL_LIMITER_RETIREMENT_SENTINEL,
      pttl: -1,
    });

    await runApplauseGlobalLimiterMigration(
      { apply: false, environment: 'production' },
      deps.value,
    );

    expect(deps.retire).not.toHaveBeenCalled();
    expect(deps.log).toHaveBeenCalledWith(expect.stringContaining('fence is active'));
  });

  it('uses the canonical verified retirement helper only with explicit apply', async () => {
    const deps = dependencies();

    await runApplauseGlobalLimiterMigration(
      { apply: true, environment: 'development' },
      deps.value,
    );

    expect(deps.inspect).not.toHaveBeenCalled();
    expect(deps.retire).toHaveBeenCalledWith('development');
    expect(deps.log).toHaveBeenCalledWith(
      'applause:v2:development:rl:global: retirement fence verified with PTTL=-1.',
    );
  });
});
