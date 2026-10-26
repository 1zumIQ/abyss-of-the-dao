// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { findAccessibleParentWindow } from './parent-window';

describe('findAccessibleParentWindow', () => {
  it('returns the first accessible parent accepted by the caller predicate', () => {
    const matchingWindow = { parent: undefined } as unknown as Window;
    const wrapperWindow = { parent: matchingWindow } as unknown as Window;
    const currentWindow = { parent: wrapperWindow } as unknown as Window;
    const visited: Window[] = [];
    const predicate = (candidate: Window): boolean => {
      visited.push(candidate);
      return candidate === matchingWindow;
    };

    expect(findAccessibleParentWindow(currentWindow, predicate)).toBe(matchingWindow);
    expect(visited[0]).toBe(wrapperWindow);
    expect(visited[1]).toBe(matchingWindow);
  });

  it('returns the immediate parent when no predicate is supplied', () => {
    const parentWindow = {} as Window;
    const currentWindow = { parent: parentWindow } as unknown as Window;

    expect(findAccessibleParentWindow(currentWindow)).toBe(parentWindow);
  });

  it('fails closed when parent access throws', () => {
    const currentWindow = {} as Window;
    Object.defineProperty(currentWindow, 'parent', {
      get() {
        throw new Error('cross-origin');
      },
    });

    expect(findAccessibleParentWindow(currentWindow)).toBeUndefined();
  });

  it('fails closed when a cross-origin parent document is inaccessible', () => {
    const parentWindow = {} as Window;
    Object.defineProperty(parentWindow, 'document', {
      get() {
        throw new DOMException('Blocked a frame with origin', 'SecurityError');
      },
    });
    const currentWindow = { parent: parentWindow } as unknown as Window;

    expect(findAccessibleParentWindow(currentWindow)).toBeUndefined();
  });
});
