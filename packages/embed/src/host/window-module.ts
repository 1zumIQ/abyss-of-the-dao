import { createEmbedRandomId } from './random-id';

/** The module, or a module it imports, failed to fetch, link or evaluate in the target realm. */
export class WindowModuleLoadError extends Error {
  constructor(readonly moduleUrl: string, options?: ErrorOptions) {
    super(`Module failed to load: ${moduleUrl}`, options);
    this.name = 'WindowModuleLoadError';
  }
}

export type WindowModuleOutcome =
  | Readonly<{ evaluated: true; module: Readonly<Record<string, unknown>> }>
  | Readonly<{ evaluated: false; error: WindowModuleLoadError }>;

type WindowModuleImport = Readonly<{
  /** Caller-owned `data-*` attributes of the inline script, such as configuration the module reads. */
  dataset?: Readonly<Record<string, string>>;
  /**
   * Receives the outcome once, synchronously from the target realm's own task.
   * A calling document detached in the meantime no longer runs its promise
   * reactions, but this call still reaches it, so state shared with live
   * documents can settle here.
   */
  onSettled(outcome: WindowModuleOutcome): void;
}>;

/**
 * Appends an inline module script to `targetWindow` and throws when the host
 * refuses it. Insertion says nothing about evaluation: some host WebViews never
 * fire `load` for an inline module, and a failed import's `error` event arrives
 * only after its fetch. A source that needs an outcome reports it itself, as
 * {@link importWindowModule} does.
 */
export function injectWindowModule(
  targetWindow: Window,
  source: string,
  dataset: Readonly<Record<string, string>> = {},
): HTMLScriptElement {
  const document = targetWindow.document;
  const script = document.createElement('script');
  script.type = 'module';
  script.textContent = source;
  Object.assign(script.dataset, dataset);
  (document.head ?? document.documentElement).append(script);
  return script;
}

/**
 * Imports `moduleUrl` into `targetWindow`'s realm through an inline module
 * script, keeping three outcomes apart:
 *
 * - insertion: the script cannot be inserted, and this call throws;
 * - load failure: the module or one of its imports fails to fetch, link or
 *   evaluate. The outcome carries a WindowModuleLoadError whose `cause` is the
 *   engine's error, and the script is removed so its dataset no longer marks a
 *   pending or configured module;
 * - evaluation: the module evaluated. What it registers is the caller's
 *   readiness to observe.
 *
 * The target realm's own `import()` decides the outcome, never the script's
 * `load` or `error` event. A host that never runs the inline script reports
 * nothing: each caller bounds its wait with its own registration deadline.
 */
export function importWindowModule(
  targetWindow: Window,
  moduleUrl: string,
  { dataset = {}, onSettled }: WindowModuleImport,
): void {
  // The inline module runs in the document's own window, never in a proxy of it.
  const realm = targetWindow.document.defaultView ?? targetWindow;
  const key = `__daoyuanWindowModule_${createEmbedRandomId(realm, 16)}`;
  const withdraw = () => {
    Reflect.deleteProperty(realm, key);
  };
  let script: HTMLScriptElement | undefined;
  Object.defineProperty(realm, key, {
    configurable: true,
    value: (evaluated: boolean, value: unknown) => {
      withdraw();
      if (evaluated) {
        onSettled({ evaluated, module: value as Readonly<Record<string, unknown>> });
        return;
      }
      script?.remove();
      onSettled({ evaluated, error: new WindowModuleLoadError(moduleUrl, { cause: value }) });
    },
  });
  const acknowledge = `window[${JSON.stringify(key)}]?.`;
  try {
    script = injectWindowModule(
      targetWindow,
      `import(${JSON.stringify(moduleUrl)}).then((module) => ${acknowledge}(true, module), (error) => ${acknowledge}(false, error));`,
      dataset,
    );
  } catch (error) {
    withdraw();
    throw error;
  }
}
