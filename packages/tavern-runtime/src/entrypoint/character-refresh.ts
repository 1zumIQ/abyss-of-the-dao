import type { TimerPort } from '@daoyuan/effect-kit/timer-port';

import { connectTavernFrame } from '../host-operations/tavern-frame';
import { WorkshopBootstrapError } from './bootstrap-error';
import { pageTimers } from './page-timers';
import { injectWindowModule } from '@daoyuan/embed/host/window-module';
import { v4 as uuidv4 } from 'uuid';

const CHARACTER_REFRESH_READY_TIMEOUT_MS = 20_000;

export type WorkshopTavernCharacterRefresh = (avatar: string) => unknown;

/**
 * Resolve the native function in the host realm, never in a runner iframe.
 * The wait for the host's module runs on `timers`, the host page's own unless
 * a test passes virtual ones.
 */
export async function resolveWorkshopTavernCharacterRefresh(
  source: Window,
  target: Window,
  timers: TimerPort = pageTimers(target),
): Promise<WorkshopTavernCharacterRefresh> {
  const nativeRefresh = connectTavernFrame(source).readCharacterRefresh();
  if (nativeRefresh.status === 'no-context') {
    throw new WorkshopBootstrapError('context-unavailable', 'SillyTavern context is unavailable');
  }
  if (nativeRefresh.status === 'present') return nativeRefresh.refresh;

  // 1.13 exports this function from script.js but not from getContext(). Use
  // the exact loaded URL (including its query), so import reuses host state.
  const scriptUrl = Array.from(target.document.scripts).find((script) => (
    script.type === 'module' && script.src !== ''
    && new URL(script.src).pathname === new URL('script.js', target.document.baseURI).pathname
    && new URL(script.src).origin === target.location.origin
  ))?.src;
  if (!scriptUrl) throw new WorkshopBootstrapError('character-refresh-unavailable', 'SillyTavern native script module is unavailable');

  const key = `__daoyuanCharacterRefresh_${uuidv4()}`;
  let timeout: unknown;
  try {
    return await new Promise<WorkshopTavernCharacterRefresh>((resolve, reject) => {
      Object.defineProperty(target, key, {
        configurable: true,
        value: (value: unknown) => {
          if (typeof value !== 'function') {
            reject(new WorkshopBootstrapError('character-refresh-unavailable', 'SillyTavern capability is missing: getOneCharacter'));
          } else {
            resolve(value as WorkshopTavernCharacterRefresh);
          }
        },
      });
      timeout = timers.setTimeout(() => {
        reject(new WorkshopBootstrapError('character-refresh-timeout', 'SillyTavern character refresh did not become ready'));
      }, CHARACTER_REFRESH_READY_TIMEOUT_MS);
      // Insertion is not evaluation in WebViews. The module's own import
      // reports both its result and its failure through the temporary callback,
      // which is removed on all exits; a refused insertion throws here.
      injectWindowModule(target,
        `import(${JSON.stringify(scriptUrl)}).then(m => window[${JSON.stringify(key)}]?.(m.getOneCharacter), () => window[${JSON.stringify(key)}]?.(undefined));`,
      );
    });
  } finally {
    if (timeout !== undefined) timers.clearTimeout(timeout);
    Reflect.deleteProperty(target, key);
  }
}
