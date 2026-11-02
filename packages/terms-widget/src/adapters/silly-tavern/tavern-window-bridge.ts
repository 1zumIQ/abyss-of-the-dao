import {
  snapshotTavernHelperGlobals,
  type TavernHelperGlobals,
} from '@daoyuan/tavern-runtime/host-operations';

/**
 * Tavern Helper globals a loader captured in its script iframe, stored on the
 * parent page where the runtime has none of its own. Loaders and runtimes of
 * different releases share this key and shape.
 */
export type TavernBridge = TavernHelperGlobals;

const TAVERN_BRIDGE_KEY = '__DaoYuanTermWidgetTavernBridge__';

type BridgeWindow = Window & { [TAVERN_BRIDGE_KEY]?: TavernBridge };

export function installTavernBridge(parentWindow: Window, bridge: TavernBridge | undefined): void {
  if (!bridge) {
    return;
  }

  (parentWindow as BridgeWindow)[TAVERN_BRIDGE_KEY] = bridge;
}

/** The bridge a loader installed on this window, else this window's own Helper globals. */
export function readTavernBridge(runtimeWindow: Window): TavernBridge | undefined {
  return (runtimeWindow as BridgeWindow)[TAVERN_BRIDGE_KEY] ?? snapshotTavernHelperGlobals(runtimeWindow);
}
