import {
  findAccessibleParentWindow,
} from '@daoyuan/ui/embed/parent-window';
import {
  injectWindowModule,
} from '@daoyuan/ui/embed/window-module';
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
  await boot();
}

/**
 * Preserve the shipped SillyTavern surface ownership contract without
 * depending on the Terms-owned Tavern bridge implementation.
 */
export function findApplauseSurfaceOwnerWindow(
  currentWindow: Window,
): Window | undefined {
  return findAccessibleParentWindow(
    currentWindow,
    (candidateWindow) => candidateWindow.document.querySelector('#chat') !== null,
  );
}

async function boot(): Promise<void> {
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
      await ensureParentSurfaceRuntime(parentWindow, appOrigin);
    }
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
): Promise<void> {
  const existing = getApplauseSurfaceRuntime(parentWindow);
  if (existing) {
    if (existing.appOrigin !== appOrigin) {
      throw new Error('Conflicting DaoYuan applause app origins in the Tavern surface.');
    }
    return;
  }

  const selector = 'script[data-daoyuan-applause-surface]';
  if (!parentWindow.document.querySelector(selector)) {
    const surfaceModuleUrl = new URL(import.meta.url);
    surfaceModuleUrl.searchParams.set('daoyuan-applause-surface', '1');
    await injectWindowModule(
      parentWindow,
      `import ${JSON.stringify(surfaceModuleUrl.href)};`,
      { appOrigin, daoyuanApplauseSurface: '' },
    );
  }

  await waitForParentSurfaceRuntime(parentWindow, appOrigin);
}

function waitForParentSurfaceRuntime(
  parentWindow: Window,
  appOrigin: string,
): Promise<void> {
  const timeoutAt = Date.now() + 4_000;
  return new Promise((resolve, reject) => {
    const inspect = () => {
      const host = getApplauseSurfaceRuntime(parentWindow);
      if (host) {
        if (host.appOrigin === appOrigin) resolve();
        else reject(new Error('Conflicting DaoYuan applause app origins in the Tavern surface.'));
        return;
      }
      if (Date.now() >= timeoutAt) {
        reject(new Error('Timed out while installing the DaoYuan applause surface runtime.'));
        return;
      }
      window.setTimeout(inspect, 10);
    };
    inspect();
  });
}
