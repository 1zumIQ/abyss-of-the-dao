import type { TavernBridge } from './daoyuan-term-widget';

const TAVERN_BRIDGE_KEY = '__DaoYuanTermWidgetTavernBridge__';

export function runtimeModuleUrlFor(scriptUrl: string): string {
  const url = new URL(scriptUrl);
  if (url.pathname.endsWith('/daoyuan-term-widget.min.js')) {
    url.pathname = url.pathname.replace(/daoyuan-term-widget\.min\.js$/, 'daoyuan-term-widget.runtime.min.js');
  } else {
    url.pathname = url.pathname.replace(/daoyuan-term-widget\.js$/, 'daoyuan-term-widget.runtime.js');
  }
  return url.href;
}

export function createTavernBridgeFromWindow(sourceWindow: Window): TavernBridge | undefined {
  const source = sourceWindow as Window & Record<string, unknown>;
  const bridge: TavernBridge = {};

  if (typeof source.eventOn === 'function') {
    bridge.eventOn = source.eventOn as TavernBridge['eventOn'];
  }
  if (typeof source.eventMakeFirst === 'function') {
    bridge.eventMakeFirst = source.eventMakeFirst as TavernBridge['eventMakeFirst'];
  }
  if (isRecord(source.tavern_events)) {
    bridge.tavern_events = source.tavern_events;
  }
  if (typeof source.retrieveDisplayedMessage === 'function') {
    bridge.retrieveDisplayedMessage = source.retrieveDisplayedMessage as TavernBridge['retrieveDisplayedMessage'];
  }
  if (typeof source.getChatMessages === 'function') {
    bridge.getChatMessages = source.getChatMessages as TavernBridge['getChatMessages'];
  }

  return Object.keys(bridge).length > 0 ? bridge : undefined;
}

export function installTavernBridge(parentWindow: Window, bridge: TavernBridge | undefined): void {
  if (!bridge) {
    return;
  }

  (parentWindow as Window & { [TAVERN_BRIDGE_KEY]?: TavernBridge })[TAVERN_BRIDGE_KEY] = bridge;
}

export function findAccessibleParentTavernWindow(currentWindow: Window): Window | undefined {
  try {
    let parentWindow = currentWindow.parent;
    const visited = new Set<Window>();

    while (parentWindow && parentWindow !== currentWindow && !visited.has(parentWindow)) {
      visited.add(parentWindow);
      if (parentWindow.document?.querySelector('#chat')) return parentWindow;

      const nextWindow = parentWindow.parent;
      if (!nextWindow || nextWindow === parentWindow) return undefined;
      parentWindow = nextWindow;
    }

    return undefined;
  } catch {
    return undefined;
  }
}

export function injectWindowModule(
  targetWindow: Window,
  source: string,
  dataset: Record<string, string> = {},
): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = targetWindow.document.createElement('script');
    script.type = 'module';
    script.textContent = source;
    Object.assign(script.dataset, dataset);
    script.addEventListener('load', () => resolve(), { once: true });
    script.addEventListener('error', () => reject(new Error('Failed to load DaoYuan widget module.')), {
      once: true,
    });
    (targetWindow.document.head ?? targetWindow.document.documentElement).append(script);

    // Inline module load events are not reliable in every WebView used by
    // JS-Slash-Runner. Import evaluation still reports its own failures.
    queueMicrotask(resolve);
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
