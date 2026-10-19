/** Canonical public HTTPS destination accepted by all Sentry reporting boundaries. */
export function parseSentryDsn(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2_048) return null;
  try {
    const url = new URL(value);
    const projectId = url.pathname.split('/').filter(Boolean).at(-1);
    return url.protocol === 'https:'
      && /^[A-Za-z0-9_]+$/u.test(url.username)
      && url.password === ''
      && url.search === ''
      && url.hash === ''
      && !value.includes('?')
      && !value.includes('#')
      && url.toString() === value
      && projectId !== undefined
      && /^\d+$/u.test(projectId)
      ? value : null;
  } catch {
    return null;
  }
}

/** Diagnostic facts for a consented error, without reading browser storage or page content. */
export function readBrowserDiagnosticContext(target: Window): Record<string, unknown> {
  const navigator = target.navigator;
  const userAgent = navigator.userAgent;
  const chromiumVersion = /(?:Chrome|Chromium)\/([\d.]+)/u.exec(userAgent)?.[1];
  const webkitVersion = /AppleWebKit\/([\d.]+)/u.exec(userAgent)?.[1];
  const androidWebview = /; wv\)/u.test(userAgent);
  return {
    userAgent,
    platform: navigator.platform,
    language: navigator.language,
    online: navigator.onLine,
    hardwareConcurrency: navigator.hardwareConcurrency,
    viewport: { width: target.innerWidth, height: target.innerHeight, pixelRatio: target.devicePixelRatio },
    embedded: target.parent !== target,
    secureContext: target.isSecureContext,
    crossOriginIsolated: target.crossOriginIsolated,
    engineVersion: chromiumVersion ?? webkitVersion,
    ...(androidWebview ? { webview: 'Android WebView', webviewVersion: chromiumVersion } : {}),
    capabilities: {
      worker: 'Worker' in target,
      webAssembly: 'WebAssembly' in target,
      sharedArrayBuffer: 'SharedArrayBuffer' in target,
      structuredClone: 'structuredClone' in target,
      messageChannel: 'MessageChannel' in target,
      cryptoSubtle: target.crypto?.subtle !== undefined,
    },
  };
}
