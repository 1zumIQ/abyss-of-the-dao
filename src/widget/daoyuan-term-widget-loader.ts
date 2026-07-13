import {
  createTavernBridgeFromWindow,
  findAccessibleParentTavernWindow,
  injectWindowModule,
  installTavernBridge,
  runtimeModuleUrlFor,
} from './daoyuan-term-widget-loader-helpers';

type RuntimeModule = {
  autoInstall?: () => Promise<unknown>;
};

await boot();

async function boot(): Promise<void> {
  const runtimeUrl = runtimeModuleUrlFor(import.meta.url);
  const parentWindow = findAccessibleParentTavernWindow(window);

  if (parentWindow) {
    installTavernBridge(parentWindow, createTavernBridgeFromWindow(window));
    await installRuntimeInParent(parentWindow, runtimeUrl);
    return;
  }

  const runtime = await import(/* webpackIgnore: true */ runtimeUrl) as RuntimeModule;
  await runtime.autoInstall?.();
}

async function installRuntimeInParent(parentWindow: Window, runtimeUrl: string): Promise<void> {
  const existingApi = parentWindow.DaoYuanTermWidget;
  if (existingApi?.autoInstall) {
    await existingApi.autoInstall();
    return;
  }

  await injectWindowModule(parentWindow, `
    import * as runtime from ${JSON.stringify(runtimeUrl)};
    await runtime.autoInstall?.();
  `);
}
