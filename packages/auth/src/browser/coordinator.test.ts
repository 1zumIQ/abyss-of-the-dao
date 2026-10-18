import { describe, expect, it, vi } from 'vitest';

import { AuthFlowCoordinator } from './coordinator';

function createHarness() {
  let now = 1_000;
  const timers = new Map<number, { callback: () => void; at: number }>();
  let nextTimer = 0;
  const states: string[] = [];
  const terminals: unknown[] = [];
  const coordinator = new AuthFlowCoordinator<string>({
    clock: {
      now: () => now,
      setTimeout(callback, delayMs) {
        const id = ++nextTimer;
        timers.set(id, { callback, at: now + delayMs });
        return id;
      },
      clearTimeout(timer) {
        timers.delete(timer as number);
      },
    },
    onState: (generation, phase) => states.push(`${generation}:${phase}`),
    onTerminal: (generation, terminal) => terminals.push({ generation, terminal }),
  });
  return {
    coordinator,
    states,
    terminals,
    advanceTo(value: number) {
      now = value;
      for (const [id, timer] of [...timers]) {
        if (timer.at <= now) {
          timers.delete(id);
          timer.callback();
        }
      }
    },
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

  it('fails and clears the generation before deadline callbacks can arrive late', () => {
    const harness = createHarness();
    const handle = harness.coordinator.begin('waiting-result');
    const failure = {
      kind: 'retryable',
      stage: 'result-poll',
      reason: 'deadline-exceeded',
    } as const;
    expect(handle.setDeadline(1_500, failure)).toBe(true);

    harness.advanceTo(1_500);

    expect(handle.signal.aborted).toBe(true);
    expect(handle.complete('late opener result')).toBe(false);
    expect(harness.terminals).toEqual([
      { generation: 1, terminal: { kind: 'failed', failure } },
    ]);
    expect(harness.states.at(-1)).toBe('1:failed');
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

