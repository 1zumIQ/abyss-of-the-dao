import * as Clock from 'effect/Clock';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';

import { AuthFlowCoordinator } from './coordinator';

const runners: TestRunner[] = [];

afterEach(async () => {
  for (const test of runners.splice(0)) await test.dispose();
});

function createHarness() {
  const test = makeTestRunner();
  runners.push(test);
  const states: string[] = [];
  const terminals: unknown[] = [];
  const now = () => test.runner.runSync(Clock.currentTimeMillis);
  const coordinator = new AuthFlowCoordinator<string>({
    clock: { now },
    runner: test.runner,
    onState: (generation, phase) => states.push(`${generation}:${phase}`),
    onTerminal: (generation, terminal) => terminals.push({ generation, terminal }),
  });
  return {
    coordinator,
    states,
    terminals,
    now,
    advance: (ms: number) => test.advance(ms),
  };
}

describe('AuthFlowCoordinator', () => {
  it('allows one terminal result and ignores late work from an old generation', () => {
    const harness = createHarness();
    const first = harness.coordinator.begin('authorizing');
    const second = harness.coordinator.begin('probing');

    expect(first.signal.aborted).toBe(true);
    expect(first.complete('late')).toBe(false);
    expect(second.transition('waiting-result')).toBe(true);
    expect(second.complete('current')).toBe(true);
    expect(second.fail({
      kind: 'retryable',
      stage: 'result-poll',
      reason: 'network',
    })).toBe(false);
    expect(harness.terminals).toEqual([
      { generation: 1, terminal: { kind: 'cancelled', reason: 'replaced' } },
      { generation: 2, terminal: { kind: 'completed', value: 'current' } },
    ]);
  });

  it('fails and clears the generation before deadline callbacks can arrive late', async () => {
    const harness = createHarness();
    const handle = harness.coordinator.begin('waiting-result');
    const failure = {
      kind: 'retryable',
      stage: 'result-poll',
      reason: 'deadline-exceeded',
    } as const;
    expect(handle.setDeadline(harness.now() + 500, failure)).toBe(true);

    await harness.advance(499);
    expect(harness.terminals).toEqual([]);
    await harness.advance(1);

    expect(handle.signal.aborted).toBe(true);
    expect(handle.complete('late opener result')).toBe(false);
    expect(harness.terminals).toEqual([
      { generation: 1, terminal: { kind: 'failed', failure } },
    ]);
    expect(harness.states.at(-1)).toBe('1:failed');
  });

  it('keeps a replaced flow\'s deadline from failing the flow that replaced it', async () => {
    const harness = createHarness();
    const failure = { kind: 'retryable', stage: 'result-poll', reason: 'deadline-exceeded' } as const;
    const first = harness.coordinator.begin('waiting-result');
    first.setDeadline(harness.now() + 500, failure);
    const second = harness.coordinator.begin('waiting-result');

    await harness.advance(10_000);

    expect(second.isActive()).toBe(true);
    expect(harness.terminals).toEqual([
      { generation: 1, terminal: { kind: 'cancelled', reason: 'replaced' } },
    ]);
  });

  it('treats explicit dismissal as control flow rather than a network failure', () => {
    const harness = createHarness();
    const handle = harness.coordinator.begin('authorizing');
    const abortSpy = vi.fn();
    handle.signal.addEventListener('abort', abortSpy);

    expect(harness.coordinator.cancel('dismissed')).toBe(true);
    expect(abortSpy).toHaveBeenCalledOnce();
    expect(harness.terminals).toEqual([
      { generation: 1, terminal: { kind: 'cancelled', reason: 'dismissed' } },
    ]);
  });
});

