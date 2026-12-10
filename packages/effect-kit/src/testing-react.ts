'use client';

import { act, cleanup } from '@testing-library/react';
import type * as Duration from 'effect/Duration';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach } from 'vitest';

import { EffectRunnerProvider } from '@daoyuan/effect-kit/react';
import type { EffectRunner } from '@daoyuan/effect-kit/run';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';

export type EffectTestClock = Readonly<{
  /** The current test's runner, for an owner that takes one directly. */
  runner: () => EffectRunner;
  /** Waits for the next sleep on the virtual clock; see `TestRunner.nextWakeUp`. */
  nextWakeUp: () => Promise<number>;
  /** How many sleeps wait on the virtual clock; see `TestRunner.pendingSleeps`. */
  pendingSleeps: () => number;
  /** Wraps a tree so its timed work runs on the virtual clock. */
  Provider: (props: Readonly<{ children?: ReactNode }>) => ReactNode;
  /** Moves the virtual clock inside `act` and lets every woken render settle. */
  advance: (duration: Duration.Input) => Promise<void>;
}>;

/**
 * Gives each test of a React test file a fresh virtual clock. Time moves only through
 * `advance`. After each test the tree unmounts first, so work it starts on the
 * way out (a section saving its last change) still has a runtime, and then the
 * clock's runtime is disposed.
 */
export function installEffectTestClock(): EffectTestClock {
  let current: TestRunner | undefined;
  const test = (): TestRunner => {
    if (current === undefined) throw new Error('The Effect test clock exists only while a test runs');
    return current;
  };
  beforeEach(() => {
    current = makeTestRunner();
  });
  afterEach(async () => {
    cleanup();
    await current?.dispose();
    current = undefined;
  });
  return {
    runner: () => test().runner,
    nextWakeUp: () => test().nextWakeUp(),
    pendingSleeps: () => test().pendingSleeps(),
    Provider: ({ children }) => createElement(EffectRunnerProvider, { runner: test().runner, children }),
    advance: (duration) => act(() => test().advance(duration)),
  };
}
