// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { findApplauseSurfaceOwnerWindow } from './';

describe('findApplauseSurfaceOwnerWindow', () => {
  it('selects the ancestor that owns the Tavern chat surface through wrappers', () => {
    const surfaceWindow = windowWithParent(undefined, true);
    const wrapperWindow = windowWithParent(surfaceWindow, false);
    const currentWindow = windowWithParent(wrapperWindow, false);

    expect(findApplauseSurfaceOwnerWindow(currentWindow)).toBe(surfaceWindow);
  });

  it('keeps a regular same-origin iframe self-contained', () => {
    const parentWindow = windowWithParent(undefined, false);
    const currentWindow = windowWithParent(parentWindow, false);

    expect(findApplauseSurfaceOwnerWindow(currentWindow)).toBeUndefined();
  });
});

function windowWithParent(parent: Window | undefined, ownsChat: boolean): Window {
  const self = {} as Window;
  Object.assign(self, {
    document: {
      querySelector: (selector: string) => selector === '#chat' && ownsChat ? {} : null,
    },
    parent: parent ?? self,
  });
  return self;
}
