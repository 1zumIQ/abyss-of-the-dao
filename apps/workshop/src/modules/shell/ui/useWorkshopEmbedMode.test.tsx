/** @vitest-environment jsdom */

import { render, renderHook } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  resolveWorkshopEmbedMode,
  useWorkshopEmbedMode,
  useWorkshopSafeAreaOwner,
} from './useWorkshopEmbedMode';

const originalParentDescriptor = Object.getOwnPropertyDescriptor(
  window,
  'parent',
);

function setWindowParent(value: unknown): void {
  Object.defineProperty(window, 'parent', {
    configurable: true,
    value,
  });
}

function restoreWindowParent(): void {
  if (originalParentDescriptor) {
    Object.defineProperty(window, 'parent', originalParentDescriptor);
  } else {
    Reflect.deleteProperty(window, 'parent');
  }
}

describe('resolveWorkshopEmbedMode', () => {
  beforeEach(() => restoreWindowParent());
  afterEach(() => restoreWindowParent());

  it('reports the canonical site as independent when the window owns its origin', () => {
    // jsdom creates window.parent === window for a fresh top-level frame.
    expect(resolveWorkshopEmbedMode(window)).toBe('independent');
  });

  it('reports the Tavern iframe as embed when window.parent is a different frame', () => {
    setWindowParent({ postMessage: () => undefined });
    expect(resolveWorkshopEmbedMode(window)).toBe('embed');
  });

  it('falls back to independent when reading on the server (no window available)', () => {
    expect(resolveWorkshopEmbedMode(undefined as unknown as Window))
      .toBe('independent');
  });
});

describe('useWorkshopEmbedMode', () => {
  beforeEach(() => restoreWindowParent());
  afterEach(() => restoreWindowParent());

  it('keeps the canonical top-level Workshop site on independent at all sizes', () => {
    const { result } = renderHook(() => useWorkshopEmbedMode());
    expect(result.current).toBe('independent');
  });

  it('reflects the iframe surface when the host redefines window.parent', () => {
    setWindowParent({ postMessage: () => undefined });
    const { result } = renderHook(() => useWorkshopEmbedMode());
    expect(result.current).toBe('embed');
  });
});

describe('SSR / server contract', () => {
  beforeEach(() => restoreWindowParent());
  afterEach(() => restoreWindowParent());

  it('renders independent server markup inside an iframe to avoid hydration mismatch', () => {
    setWindowParent({ postMessage: () => undefined });
    function Mode() {
      return <output>{useWorkshopEmbedMode()}</output>;
    }
    const container = document.createElement('div');
    container.innerHTML = renderToString(<Mode />);
    expect(container.textContent).toBe('independent');
  });
});

describe('Workshop safe-area ownership', () => {
  const originalUrl = window.location.href;

  beforeEach(() => {
    restoreWindowParent();
    window.history.replaceState(null, '', '/workshop/configurations');
  });
  afterEach(() => {
    restoreWindowParent();
    window.history.replaceState(null, '', originalUrl);
  });

  it('ignores the host hint on a top-level page', () => {
    window.history.replaceState(null, '', '/workshop/configurations?tavernSafeArea=host');
    const { result } = renderHook(() => useWorkshopSafeAreaOwner());
    expect(result.current).toBe('system');
  });

  it.each(['', '?tavernSafeArea=unknown', '?tavernSafeArea=HOST'])(
    'retains system insets for an iframe with hint %s',
    (query) => {
      setWindowParent({});
      window.history.replaceState(null, '', `/workshop/configurations${query}`);
      const { result, rerender } = renderHook(() => useWorkshopSafeAreaOwner());
      expect(result.current).toBe('system');
      window.history.pushState(null, '', '/workshop/library?tavernSafeArea=host');
      rerender();
      expect(result.current).toBe('system');
    },
  );

  it('hydrates an accepted iframe hint and retains it through in-app navigation', () => {
    setWindowParent({});
    window.history.replaceState(null, '', '/workshop/configurations?tavernSafeArea=host');
    function Ownership() {
      return <output aria-label="Safe-area owner">{useWorkshopSafeAreaOwner()}</output>;
    }
    const container = document.createElement('div');
    container.innerHTML = renderToString(<Ownership />);
    expect(container.textContent).toBe('system');
    document.body.append(container);
    const { getByLabelText, rerender } = render(<Ownership />, { container, hydrate: true });
    expect(getByLabelText('Safe-area owner').textContent).toBe('host');
    window.history.pushState(null, '', '/workshop/library');
    rerender(<Ownership />);
    expect(getByLabelText('Safe-area owner').textContent).toBe('host');
    window.history.replaceState(null, '', '/workshop/configurations?tavernSafeArea=unknown');
    rerender(<Ownership />);
    expect(getByLabelText('Safe-area owner').textContent).toBe('host');
  });
});
