export type ParentWindowPredicate = (candidateWindow: Window) => boolean;

/**
 * Accepts the window that renders SillyTavern's `#chat` surface, the host
 * page that script iframes join. Widgets pass it to `findAccessibleParentWindow`.
 */
export const isTavernChatWindow: ParentWindowPredicate = (candidateWindow) => (
  candidateWindow.document?.querySelector('#chat') !== null
);

export function findAccessibleParentWindow(
  currentWindow: Window,
  predicate: ParentWindowPredicate = () => true,
): Window | undefined {
  try {
    let parentWindow = currentWindow.parent;
    const visited = new Set<Window>();

    while (parentWindow && parentWindow !== currentWindow && !visited.has(parentWindow)) {
      visited.add(parentWindow);

      // A cross-origin WindowProxy exposes `parent` but throws when its
      // document is read. Do not return a parent that consumers cannot use.
      void Reflect.get(parentWindow, 'document');
      if (predicate(parentWindow)) {
        return parentWindow;
      }

      const nextWindow = parentWindow.parent;
      if (!nextWindow || nextWindow === parentWindow) {
        return undefined;
      }
      parentWindow = nextWindow;
    }

    return undefined;
  } catch {
    // A cross-origin parent: this frame has no host page it can use.
    return undefined;
  }
}

/**
 * The page that renders the Tavern chat, as the window its document belongs to.
 * Tavern Helper gives a script frame a proxy of that page as `window.parent`:
 * it binds constructors, and when the frame unloads it reverts writes made
 * through it and removes elements created through it. State shared by the page
 * therefore goes to `document.defaultView`, never to the parent itself.
 */
export function findTavernPageWindow(sourceWindow: Window): Window | undefined {
  const parent = findAccessibleParentWindow(sourceWindow, isTavernChatWindow);
  return parent?.document?.defaultView ?? parent;
}
