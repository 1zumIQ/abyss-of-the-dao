/** @vitest-environment jsdom */

import { render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  WorkshopEmbedModeSwitch,
  getServerWorkshopEmbedMode,
  getWorkshopEmbedMode,
  resolveWorkshopEmbedMode,
  useWorkshopEmbedMode,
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

describe('WorkshopEmbedModeSwitch', () => {
  beforeEach(() => restoreWindowParent());
  afterEach(() => restoreWindowParent());

  it('renders the independent branch on the canonical Workshop deployment', () => {
    const embed = vi.fn(() => <em>embed branch</em>);
    const independent = vi.fn(() => <em>independent branch</em>);
    const { container } = render(
      <WorkshopEmbedModeSwitch embed={embed} independent={independent} />,
    );
    expect(container.textContent).toContain('independent branch');
    expect(embed).not.toHaveBeenCalled();
  });

  it('renders the embed branch when window.parent is a separate frame', () => {
    setWindowParent({ postMessage: () => undefined });
    const embed = vi.fn(() => <em>embed branch</em>);
    const independent = vi.fn(() => <em>independent branch</em>);
    const { container } = render(
      <WorkshopEmbedModeSwitch embed={embed} independent={independent} />,
    );
    expect(container.textContent).toContain('embed branch');
    expect(independent).not.toHaveBeenCalled();
  });
});

describe('SSR / server contract', () => {
  it('defaults to independent for the initial server markup to avoid hydration mismatch', () => {
    expect(getServerWorkshopEmbedMode()).toBe('independent');
    expect(getWorkshopEmbedMode()).toBe('independent');
  });
});