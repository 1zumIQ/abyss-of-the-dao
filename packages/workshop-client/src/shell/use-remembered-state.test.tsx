/** @vitest-environment jsdom */

import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { forgetRememberedState, useRememberedState } from './use-remembered-state';

describe('useRememberedState', () => {
  afterEach(() => forgetRememberedState());

  it('resumes the latest value when the component mounts again under the same key', () => {
    const first = renderHook(() => useRememberedState('view', 'installations'));
    act(() => first.result.current[1]('migrate'));
    first.unmount();

    expect(renderHook(() => useRememberedState('view', 'installations')).result.current[0]).toBe('migrate');
    expect(renderHook(() => useRememberedState('other', 'installations')).result.current[0]).toBe('installations');
  });

  it('starts from the initial value once forgotten', () => {
    const first = renderHook(() => useRememberedState('view', 'installations'));
    act(() => first.result.current[1]('migrate'));
    first.unmount();
    forgetRememberedState();

    expect(renderHook(() => useRememberedState('view', 'installations')).result.current[0]).toBe('installations');
  });
});
