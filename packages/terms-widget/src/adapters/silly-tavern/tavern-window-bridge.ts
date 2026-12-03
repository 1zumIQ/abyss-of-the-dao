import {
  connectTavernHelper,
  snapshotTavernHelperGlobals,
  type TavernHelperHost,
  type TavernHelperGlobals,
} from '@daoyuan/tavern-runtime/host-operations';

/**
 * Tavern Helper globals a loader captured in its script iframe, stored on the
 * parent page where the runtime has none of its own. Loaders and runtimes of
 * different releases share this key and shape.
 */
export type TavernBridge = TavernHelperGlobals;

const TAVERN_BRIDGE_KEY = '__DaoYuanTermWidgetTavernBridge__';
export const DEFAULT_OWNER_KEY = Symbol.for('@daoyuan/terms-widget/default-owner');

type BridgeWindow = Window & { [TAVERN_BRIDGE_KEY]?: TavernBridge };

export function installTavernBridge(parentWindow: Window, bridge: TavernBridge | undefined): void {
  if (!bridge) {
    return;
  }

  (parentWindow as BridgeWindow)[TAVERN_BRIDGE_KEY] = bridge;
}

export function clearInstalledTavernBridge(parentWindow: Window, bridge: TavernBridge | undefined): void {
  const target = parentWindow as BridgeWindow;
  if (bridge && target[TAVERN_BRIDGE_KEY] === bridge) delete target[TAVERN_BRIDGE_KEY];
}

/** The bridge a loader installed on this window, else this window's own Helper globals. */
export function readTavernBridge(runtimeWindow: Window): TavernBridge | undefined {
  return (runtimeWindow as BridgeWindow)[TAVERN_BRIDGE_KEY] ?? snapshotTavernHelperGlobals(runtimeWindow);
}

/** Metadata and event consumers follow the live runner without rebuilding the matcher or index. */
export function createWidgetTavernHelper(bridge: TavernBridge | undefined, hostWindow: Window) {
  let runner = connectTavernHelper(bridge);
  const subscriptions = new Set<() => void>();
  const parent = connectTavernHelper(undefined, {
    hostWindow,
    fallbackEvents: (priority) => (key, listener) => {
      const subscribe = () => runner.events(priority)(key, listener);
      let stop = subscribe();
      const rebind = () => {
        stop();
        stop = subscribe();
      };
      subscriptions.add(rebind);
      return () => {
        subscriptions.delete(rebind);
        stop();
      };
    },
  });
  const helper: TavernHelperHost = {
    ...parent,
    readChatMessages: (id, query) => runner.readChatMessages(id, query),
    readDisplayedMessage: (id) => runner.readDisplayedMessage(id),
  };

  return {
    helper,
    useBridge(next: TavernBridge | undefined) {
      if (bridge === next) return;
      bridge = next;
      runner = connectTavernHelper(next);
      for (const rebind of subscriptions) rebind();
    },
  };
}
