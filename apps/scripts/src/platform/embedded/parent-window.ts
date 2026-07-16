export type ParentWindowPredicate = (candidateWindow: Window) => boolean;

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
      void parentWindow.document;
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
    return undefined;
  }
}
