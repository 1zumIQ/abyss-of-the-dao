/**
 * Behavioral fixture for JS-Slash-Runner's parent/document protection contract.
 * Reference: N0VI028/JS-Slash-Runner, commit
 * 4dd4b873f191accb5dd933089ddf36b846458585, src/iframe/cleanup_protector.js.
 *
 * Validated against the real helper in Chromium and WebKit. Keep this fixture
 * self-contained: third-party/ is an optional, ignored developer checkout.
 * jQuery wrapping and mutations inside the runner document are outside this
 * parent-window contract. Native descriptor forwarding is deliberate.
 */
export function installJsSlashRunnerParentProtection(
  source: Window,
  iframeId: string,
): void {
  const host = source.parent;
  const writes = new Map<PropertyKey, { existed: boolean; value: unknown }>();
  const readMember = (target: object, key: PropertyKey): unknown => {
    const value: unknown = Reflect.get(target, key);
    if (typeof value !== 'function') return value;
    const descriptor = Object.getOwnPropertyDescriptor(target, key);
    if (descriptor && !descriptor.writable && !descriptor.configurable) return value;
    return (value as (...args: unknown[]) => unknown).bind(target);
  };
  const recordWrite = (key: PropertyKey): void => {
    if (!writes.has(key)) {
      writes.set(key, {
        existed: Reflect.has(host, key),
        value: Reflect.get(host, key) as unknown,
      });
    }
  };
  const tag = <T extends Element>(element: T): T => {
    element.setAttribute('data-th-iframe-id', iframeId);
    return element;
  };
  const documentProxy = new Proxy(host.document, {
    get(document, key) {
      if (key === 'createElement') {
        return (...args: Parameters<Document['createElement']>) => (
          tag(document.createElement(...args))
        );
      }
      if (key === 'createElementNS') {
        return (...args: Parameters<Document['createElementNS']>) => (
          tag(document.createElementNS(...args))
        );
      }
      return readMember(document, key);
    },
  });
  const windowAliases = new Set<PropertyKey>(['parent', 'window', 'self', 'top', 'globalThis']);
  const parentProxy: Window = new Proxy(host, {
    get(target, key): unknown {
      if (windowAliases.has(key)) return parentProxy;
      if (key === 'document') return documentProxy;
      return readMember(target, key);
    },
    set(target, key, value: unknown) {
      recordWrite(key);
      return Reflect.set(target, key, value);
    },
    deleteProperty(target, key) {
      recordWrite(key);
      return Reflect.deleteProperty(target, key);
    },
  });
  const parentDescriptor = {
    configurable: true,
    enumerable: true,
    get: () => parentProxy,
    set: () => undefined,
  };
  Object.defineProperty(source, 'parent', parentDescriptor);
  if (Object.getOwnPropertyDescriptor(source, 'top')?.configurable) {
    Object.defineProperty(source, 'top', parentDescriptor);
  }
  source.addEventListener('pagehide', () => {
    for (const [key, original] of writes) {
      if (original.existed) Reflect.set(host, key, original.value);
      else Reflect.deleteProperty(host, key);
    }
    const selector = `[data-th-iframe-id="${CSS.escape(iframeId)}"]`;
    for (const element of host.document.querySelectorAll(selector)) {
      if (!element.parentElement?.closest(selector)) element.remove();
    }
  });
}
