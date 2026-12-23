// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { findAccessibleParentWindow, findTavernPageWindow, isTavernChatWindow } from './parent-window';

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

describe('isTavernChatWindow', () => {
  const chatWindow = (ownsChat: boolean, parent?: Window): Window => ({
    document: { querySelector: (selector: string) => selector === '#chat' && ownsChat ? {} : null },
    parent,
  }) as unknown as Window;

  it('finds the SillyTavern chat surface through wrapper frames', () => {
    const tavernWindow = chatWindow(true);
    const currentWindow = { parent: chatWindow(false, tavernWindow) } as unknown as Window;

    expect(findAccessibleParentWindow(currentWindow, isTavernChatWindow)).toBe(tavernWindow);
  });

  it('keeps a regular same-origin iframe self-contained', () => {
    const currentWindow = { parent: chatWindow(false) } as unknown as Window;

    expect(findAccessibleParentWindow(currentWindow, isTavernChatWindow)).toBeUndefined();
  });
});

describe('findTavernPageWindow', () => {
  const page = { name: 'page' } as unknown as Window;
  const frameOf = (document: object) => ({ parent: { document } }) as unknown as Window;
  const chat = { querySelector: () => ({}) };

  it('reaches the page behind Tavern Helper\'s parent proxy', () => {
    expect(findTavernPageWindow(frameOf({ ...chat, defaultView: page }))).toBe(page);
  });

  it('finds no page outside Tavern', () => {
    expect(findTavernPageWindow(frameOf({ querySelector: () => null, defaultView: page }))).toBeUndefined();
  });
});
