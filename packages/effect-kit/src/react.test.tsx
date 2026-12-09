import { act, render } from '@testing-library/react';
import * as Effect from 'effect/Effect';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { EffectRunnerProvider, useScopedEffect } from '@daoyuan/effect-kit/react';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';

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
