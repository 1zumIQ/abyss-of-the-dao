import { act, render } from '@testing-library/react';
import * as Effect from 'effect/Effect';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { EffectRunnerProvider, useScopedEffect, useTimerSlot } from '@daoyuan/effect-kit/react';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';
import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';

function Autosave({ draft, save }: Readonly<{ draft: string; save: (draft: string) => void }>) {
  useScopedEffect(() => Effect.sleep('2 seconds').pipe(Effect.andThen(Effect.sync(() => { save(draft); }))), [draft, save]);
  return null;
}

describe('useScopedEffect', () => {
  let test: TestRunner;
  const saved: string[] = [];
  const save = (draft: string): void => { saved.push(draft); };
  const tree = (draft: string) => (
    <EffectRunnerProvider runner={test.runner}><Autosave draft={draft} save={save} /></EffectRunnerProvider>
  );

  beforeEach(() => {
    test = makeTestRunner();
    saved.length = 0;
  });
  afterEach(() => test.dispose());

  it('runs the work once its delay has passed', async () => {
    render(tree('a'));

    await act(() => test.advance('2 seconds'));

    expect(saved).toEqual(['a']);
  });

  it('restarts the work when a dependency changes', async () => {
    const view = render(tree('a'));
    await act(() => test.advance('1 second'));

    view.rerender(tree('ab'));
    await act(() => test.advance('2 seconds'));

    expect(saved).toEqual(['ab']);
  });

  it('interrupts the work on unmount', async () => {
    const view = render(tree('a'));

    view.unmount();
    await act(() => test.advance('10 seconds'));

    expect(saved).toEqual([]);
  });
});

function CopiedLabel({ copied, onReset }: Readonly<{ copied: number; onReset: () => void }>) {
  const reset = useTimerSlot();
  if (copied > 0) reset.arm('2 seconds', onReset);
  return null;
}

function Presence({ reviewer, beat }: Readonly<{ reviewer: string | undefined; beat: (reviewer: string) => void }>) {
  useScopedEffect(() => reviewer === undefined
    ? undefined
    : Effect.sleep('30 seconds').pipe(Effect.andThen(Effect.sync(() => { beat(reviewer); }))), [reviewer, beat]);
  return null;
}

describe('useTimerSlot', () => {
  const clock = installEffectTestClock();
  let resets = 0;
  const onReset = (): void => { resets += 1; };
  const tree = (copied: number) => <clock.Provider><CopiedLabel copied={copied} onReset={onReset} /></clock.Provider>;

  beforeEach(() => {
    resets = 0;
  });

  it('restarts the wait when it is armed again and runs the action once', async () => {
    const view = render(tree(1));
    await clock.advance('1500 millis');
    view.rerender(tree(2));
    await clock.advance('1500 millis');
    const beforeSecondDelay = resets;

    await clock.advance('500 millis');

    expect({ beforeSecondDelay, resets }).toEqual({ beforeSecondDelay: 0, resets: 1 });
  });

  it('runs nothing after the component unmounts', async () => {
    const view = render(tree(1));
    view.unmount();

    await clock.advance('1 minute');

    expect(resets).toBe(0);
  });
});

describe('useScopedEffect with nothing to run', () => {
  let test: TestRunner;
  beforeEach(() => {
    test = makeTestRunner();
  });
  afterEach(() => test.dispose());

  it('starts work only once the component has something to run', async () => {
    const beats: string[] = [];
    const beat = (reviewer: string): void => { beats.push(reviewer); };
    const tree = (reviewer: string | undefined) => (
      <EffectRunnerProvider runner={test.runner}><Presence reviewer={reviewer} beat={beat} /></EffectRunnerProvider>
    );
    const view = render(tree(undefined));
    await act(() => test.advance('1 minute'));
    const whileSignedOut = [...beats];

    view.rerender(tree('ada'));
    await act(() => test.advance('30 seconds'));

    expect({ whileSignedOut, beats }).toEqual({ whileSignedOut: [], beats: ['ada'] });
  });
});
