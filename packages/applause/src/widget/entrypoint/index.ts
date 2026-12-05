import {
  findAccessibleParentWindow,
  isTavernChatWindow,
} from '@daoyuan/embed/host/parent-window';
import {
  importWindowModule,
} from '@daoyuan/embed/host/window-module';
import {
  normalizeHttpOrigin,
} from '@daoyuan/auth/external-auth-host';
import {
  configureDaoyuanApplauseVersionPolicy,
  DAOYUAN_APPLAUSE_TAG,
  findApplauseScriptAppOrigin,
  registerDaoyuanApplauseElement,
  type ApplauseWidgetVersionPolicy,
} from '../element';
import {
  DEFAULT_APPLAUSE_APP_ORIGIN,
  getApplauseSurfaceRuntime,
  installApplauseSurfaceRuntime,
} from '../runtime';

const PARENT_INSTALLATION_TIMEOUT_MS = 4_000;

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
  // The Tavern page evaluates this module too, which registers the element there.
  await installInParent({
    parentWindow,
    module: { url: import.meta.url, dataset: { appOrigin, daoyuanApplause: '' } },
    probe: () => parentWindow.customElements?.get(DAOYUAN_APPLAUSE_TAG),
    signal,
    timeoutMessage: 'Timed out while registering the DaoYuan applause element in the Tavern page.',
  });
}

async function ensureParentSurfaceRuntime(
  parentWindow: Window,
  appOrigin: string,
  signal: AbortSignal,
): Promise<void> {
  const selector = 'script[data-daoyuan-applause-surface]';
  let module: ParentModule | undefined;
  if (!getApplauseSurfaceRuntime(parentWindow) && !parentWindow.document.querySelector(selector)) {
    const surfaceModuleUrl = new URL(import.meta.url);
    surfaceModuleUrl.searchParams.set('daoyuan-applause-surface', '1');
    module = { url: surfaceModuleUrl.href, dataset: { appOrigin, daoyuanApplauseSurface: '' } };
  }

  const host = await installInParent({
    parentWindow,
    module,
    probe: () => getApplauseSurfaceRuntime(parentWindow),
    signal,
    timeoutMessage: 'Timed out while installing the DaoYuan applause surface runtime.',
  });
  if (host.appOrigin !== appOrigin) {
    throw new Error('Conflicting DaoYuan applause app origins in the Tavern surface.');
  }
}

type ParentModule = Readonly<{ url: string; dataset: Readonly<Record<string, string>> }>;

/**
 * Imports `module` into the Tavern page, when given, and waits until `probe`
 * observes what the page installed. A module that cannot load ends the wait at
 * once; one that never reports evaluation meets the same deadline as one that
 * evaluates without installing.
 */
function installInParent<T>({ parentWindow, module, probe, signal, timeoutMessage }: Readonly<{
  parentWindow: Window;
  module: ParentModule | undefined;
  probe: () => T | undefined;
  signal: AbortSignal;
  timeoutMessage: string;
}>): Promise<T> {
  const timeoutAt = Date.now() + PARENT_INSTALLATION_TIMEOUT_MS;
  return new Promise<T>((resolve, reject) => {
    let timer: number | undefined;
    const stop = () => finish(() => reject(new DOMException('Applause installation ended', 'AbortError')));
    const finish = (settle: () => void) => {
      window.clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      settle();
    };
    if (module) {
      importWindowModule(parentWindow, module.url, {
        dataset: module.dataset,
        onSettled: (outcome) => {
          if (!outcome.evaluated) finish(() => reject(outcome.error));
        },
      });
    }
    const inspect = () => {
      if (signal.aborted) { stop(); return; }
      const installed = probe();
      if (installed !== undefined) {
        finish(() => resolve(installed));
        return;
      }
      if (Date.now() >= timeoutAt) {
        finish(() => reject(new Error(timeoutMessage)));
        return;
      }
      timer = window.setTimeout(inspect, 10);
    };
    signal.addEventListener('abort', stop, { once: true });
    inspect();
  });
}
