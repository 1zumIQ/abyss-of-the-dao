import {
  createTavernBridgeFromWindow,
  findAccessibleParentTavernWindow,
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

  await injectParentModule(parentWindow, `
    import * as runtime from ${JSON.stringify(runtimeUrl)};
    await runtime.autoInstall?.();
  `);
}

function injectParentModule(parentWindow: Window, source: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = parentWindow.document.createElement('script');
    script.type = 'module';
    script.textContent = source;
    script.addEventListener('load', () => resolve(), { once: true });
    script.addEventListener('error', () => reject(new Error('Failed to load DaoYuan term widget runtime.')), {
      once: true,
    });
    (parentWindow.document.head ?? parentWindow.document.documentElement).append(script);

    queueMicrotask(resolve);
  });
}
