import { findAccessibleParentWindow } from '@daoyuan/ui/embed/parent-window';
import type { TavernBridge } from './scan-eligibility';

const TAVERN_BRIDGE_KEY = '__DaoYuanTermWidgetTavernBridge__';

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
  return findAccessibleParentWindow(
    currentWindow,
    (candidateWindow) => candidateWindow.document?.querySelector('#chat') !== null,
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
