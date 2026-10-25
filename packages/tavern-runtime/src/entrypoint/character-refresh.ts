import { WorkshopBootstrapError } from './bootstrap-error';
import { injectWindowModule } from '@daoyuan/ui/embed/window-module';
import { v4 as uuidv4 } from 'uuid';

export type WorkshopTavernCharacterRefresh = (avatar: string) => unknown;

/** Resolve the native function in the host realm, never in a runner iframe. */
export async function resolveWorkshopTavernCharacterRefresh(
  source: Window,
  target: Window,
): Promise<WorkshopTavernCharacterRefresh> {
  const sillyTavern: unknown = Reflect.get(source, 'SillyTavern');
  if (typeof sillyTavern !== 'object' || sillyTavern === null) {
    throw new WorkshopBootstrapError('context-unavailable', 'SillyTavern context is unavailable');
  }
  const getContext: unknown = Reflect.get(sillyTavern, 'getContext');
  if (typeof getContext !== 'function') {
    throw new WorkshopBootstrapError('context-unavailable', 'SillyTavern context is unavailable');
  }
  const context: unknown = getContext.call(sillyTavern);
  if (typeof context !== 'object' || context === null) {
    throw new WorkshopBootstrapError('context-unavailable', 'SillyTavern context is unavailable');
  }
  const nativeRefresh: unknown = Reflect.get(context, 'getOneCharacter');
  if (typeof nativeRefresh === 'function') {
    return (nativeRefresh as WorkshopTavernCharacterRefresh).bind(context);
  }

  // 1.13 exports this function from script.js but not from getContext(). Use
  // the exact loaded URL (including its query), so import reuses host state.
  const scriptUrl = Array.from(target.document.scripts).find((script) => (
    script.type === 'module' && script.src !== ''
    && new URL(script.src).pathname === new URL('script.js', target.document.baseURI).pathname
    && new URL(script.src).origin === target.location.origin
  ))?.src;
  if (!scriptUrl) throw new WorkshopBootstrapError('character-refresh-unavailable', 'SillyTavern native script module is unavailable');

  const key = `__daoyuanCharacterRefresh_${uuidv4()}`;
  let timeout: number | undefined;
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
      timeout = target.setTimeout(() => {
        reject(new WorkshopBootstrapError('character-refresh-timeout', 'SillyTavern character refresh did not become ready'));
      }, 20_000);
      // Injection completion is not module evaluation completion in WebViews.
      // The temporary callback acknowledges evaluation and is removed on all exits.
      void injectWindowModule(target,
        `import(${JSON.stringify(scriptUrl)}).then(m => window[${JSON.stringify(key)}]?.(m.getOneCharacter), () => window[${JSON.stringify(key)}]?.(undefined));`,
      ).catch(reject);
    });
  } finally {
    target.clearTimeout(timeout);
    Reflect.deleteProperty(target, key);
  }
}
