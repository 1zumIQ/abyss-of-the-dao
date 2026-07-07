// src/widget/daoyuan-term-widget-loader-helpers.ts
var TAVERN_BRIDGE_KEY = "__DaoYuanTermWidgetTavernBridge__";
function runtimeModuleUrlFor(scriptUrl) {
  const url = new URL(scriptUrl);
  if (url.pathname.endsWith("/daoyuan-term-widget.min.js")) {
    url.pathname = url.pathname.replace(/daoyuan-term-widget\.min\.js$/, "daoyuan-term-widget.runtime.min.js");
  } else {
    url.pathname = url.pathname.replace(/daoyuan-term-widget\.js$/, "daoyuan-term-widget.runtime.js");
  }
  return url.href;
}
function createTavernBridgeFromWindow(sourceWindow) {
  const source = sourceWindow;
  const bridge = {};
  if (typeof source.eventOn === "function") {
    bridge.eventOn = source.eventOn;
  }
  if (isRecord(source.tavern_events)) {
    bridge.tavern_events = source.tavern_events;
  }
  if (typeof source.retrieveDisplayedMessage === "function") {
    bridge.retrieveDisplayedMessage = source.retrieveDisplayedMessage;
  }
  if (typeof source.getChatMessages === "function") {
    bridge.getChatMessages = source.getChatMessages;
  }
  return Object.keys(bridge).length > 0 ? bridge : void 0;
}
function installTavernBridge(parentWindow, bridge) {
  if (!bridge) {
    return;
  }
  parentWindow[TAVERN_BRIDGE_KEY] = bridge;
}
function findAccessibleParentTavernWindow(currentWindow) {
  try {
    const parentWindow = currentWindow.parent;
    if (!parentWindow || parentWindow === currentWindow) {
      return void 0;
    }
    return parentWindow.document?.querySelector("#chat") ? parentWindow : void 0;
  } catch {
    return void 0;
  }
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// src/widget/daoyuan-term-widget-loader.ts
await boot();
async function boot() {
  const runtimeUrl = runtimeModuleUrlFor(import.meta.url);
  const parentWindow = findAccessibleParentTavernWindow(window);
  if (parentWindow) {
    installTavernBridge(parentWindow, createTavernBridgeFromWindow(window));
    await installRuntimeInParent(parentWindow, runtimeUrl);
    return;
  }
  const runtime = await import(
    /* webpackIgnore: true */
    runtimeUrl
  );
  await runtime.autoInstall?.();
}
async function installRuntimeInParent(parentWindow, runtimeUrl) {
  const existingApi = parentWindow.DaoYuanTermWidget;
  if (existingApi?.autoInstall) {
    await existingApi.autoInstall();
    return;
  }
  await injectParentModule(parentWindow, `
    import * as runtime from ${JSON.stringify(runtimeUrl)};
    await runtime.autoInstall?.();
  `);
}
function injectParentModule(parentWindow, source) {
  return new Promise((resolve, reject) => {
    const script = parentWindow.document.createElement("script");
    script.type = "module";
    script.textContent = source;
    script.addEventListener("load", () => resolve(), { once: true });
    script.addEventListener("error", () => reject(new Error("Failed to load DaoYuan term widget runtime.")), {
      once: true
    });
    (parentWindow.document.head ?? parentWindow.document.documentElement).append(script);
    queueMicrotask(resolve);
  });
}
