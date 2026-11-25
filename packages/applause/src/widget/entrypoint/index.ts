import {
  findAccessibleParentWindow,
  isTavernChatWindow,
} from '@daoyuan/embed/host/parent-window';
import {
  injectWindowModule,
} from '@daoyuan/embed/host/window-module';
import {
  normalizeHttpOrigin,
} from '@daoyuan/auth/external-auth-host';
import {
  configureDaoyuanApplauseVersionPolicy,
  findApplauseScriptAppOrigin,
  registerDaoyuanApplauseElement,
  type ApplauseWidgetVersionPolicy,
} from '../element';
import {
  DEFAULT_APPLAUSE_APP_ORIGIN,
  getApplauseSurfaceRuntime,
  installApplauseSurfaceRuntime,
} from '../runtime';

export type ApplauseWidgetEntrypointOptions = {
  versionPolicy: ApplauseWidgetVersionPolicy;
};

export async function initializeDaoyuanApplauseWidget({
  versionPolicy,
}: ApplauseWidgetEntrypointOptions): Promise<void> {
  configureDaoyuanApplauseVersionPolicy(versionPolicy);
  const controller = new AbortController();
  const stop = (event: PageTransitionEvent) => {
    if (!event.persisted) controller.abort();
  };
  window.addEventListener('pagehide', stop);
  try {
    await boot(controller.signal);
  } catch (error) {
    if (!controller.signal.aborted) throw error;
  } finally {
    window.removeEventListener('pagehide', stop);
  }
}

/** The SillyTavern page that owns the Applause surface, when this script runs in its iframe. */
export function findApplauseSurfaceOwnerWindow(
  currentWindow: Window,
): Window | undefined {
  return findAccessibleParentWindow(currentWindow, isTavernChatWindow);
}

async function boot(signal: AbortSignal): Promise<void> {
  const appOrigin = normalizeHttpOrigin(
    findApplauseScriptAppOrigin() ?? DEFAULT_APPLAUSE_APP_ORIGIN,
  ) ?? DEFAULT_APPLAUSE_APP_ORIGIN;
  const isSurfaceRuntime = new URL(import.meta.url).searchParams.has(
    'daoyuan-applause-surface',
  );
  if (isSurfaceRuntime) {
    installApplauseSurfaceRuntime(window, appOrigin);
    return;
  }

  const isLocalMode = document.currentScript?.hasAttribute('data-local-mode') === true
    || document.querySelector('script[data-daoyuan-applause][data-local-mode]') !== null;
  const parentWindow = findApplauseSurfaceOwnerWindow(window);

  if (isLocalMode) {
    if (parentWindow) {
      await ensureParentSurfaceRuntime(parentWindow, appOrigin, signal);
    }
    signal.throwIfAborted();
    registerDaoyuanApplauseElement(parentWindow ?? window);
    return;
  }

  if (!parentWindow) {
    registerDaoyuanApplauseElement();
    return;
  }
  await injectWindowModule(
    parentWindow,
    `import ${JSON.stringify(import.meta.url)};`,
    { appOrigin, daoyuanApplause: '' },
  );
}

async function ensureParentSurfaceRuntime(
  parentWindow: Window,
  appOrigin: string,
  signal: AbortSignal,
): Promise<void> {
  const selector = 'script[data-daoyuan-applause-surface]';
  if (!getApplauseSurfaceRuntime(parentWindow) && !parentWindow.document.querySelector(selector)) {
    const surfaceModuleUrl = new URL(import.meta.url);
    surfaceModuleUrl.searchParams.set('daoyuan-applause-surface', '1');
    await injectWindowModule(
      parentWindow,
      `import ${JSON.stringify(surfaceModuleUrl.href)};`,
      { appOrigin, daoyuanApplauseSurface: '' },
    );
  }

  const timeoutAt = Date.now() + 4_000;
  await new Promise<void>((resolve, reject) => {
    let timer: number | undefined;
    const stop = () => finish(new DOMException('Applause installation ended', 'AbortError'));
    const finish = (error?: Error) => {
      window.clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      if (error !== undefined) reject(error);
      else resolve();
    };
    const inspect = () => {
      if (signal.aborted) { stop(); return; }
      const host = getApplauseSurfaceRuntime(parentWindow);
      if (host) {
        if (host.appOrigin === appOrigin) finish();
        else finish(new Error('Conflicting DaoYuan applause app origins in the Tavern surface.'));
        return;
      }
      if (Date.now() >= timeoutAt) {
        finish(new Error('Timed out while installing the DaoYuan applause surface runtime.'));
        return;
      }
      timer = window.setTimeout(inspect, 10);
    };
    signal.addEventListener('abort', stop, { once: true });
    inspect();
  });
}
