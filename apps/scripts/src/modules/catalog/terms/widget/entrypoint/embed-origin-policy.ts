/**
 * Embed origin admission policy for the Tavern term widget.
 *
 * Trust is derived from provenance instead of deployment-name heuristics:
 * - built-in product origins are always trusted;
 * - the origin that served the executing runtime is trusted;
 * - index-declared origins must still satisfy the first-party hostname policy;
 * - explicit install overrides never mint trust on their own.
 */

export const TRUSTED_PRODUCT_ORIGINS: readonly string[] = [
  'https://daoyuan.mayuworld.com',
  'https://cdn.daoyuan.mayuworld.com',
];

export type TrustedEmbedOriginContext = {
  runtimeOrigin: string;
  installationOrigin: string;
  canonicalOrigin: string;
  appOrigin: string;
  assetOrigin?: string;
};

/** Baseline trust available as soon as the runtime module executes. */
export function runtimeTrustedEmbedOrigins(runtimeOrigin: string): ReadonlySet<string> {
  const origins = new Set<string>();
  for (const productOrigin of TRUSTED_PRODUCT_ORIGINS) {
    addOrigin(origins, productOrigin);
  }
  addOrigin(origins, runtimeOrigin);
  return origins;
}

/**
 * Resolve the complete install-time allowlist without allowing an untrusted
 * `install({ origin })` or `indexUrl` to expand the shared iframe trust seal.
 */
export function resolveTrustedEmbedOrigins({
  runtimeOrigin,
  installationOrigin,
  canonicalOrigin,
  appOrigin,
  assetOrigin,
}: TrustedEmbedOriginContext): ReadonlySet<string> {
  const origins = new Set(runtimeTrustedEmbedOrigins(runtimeOrigin));

  for (const candidate of [canonicalOrigin, appOrigin, assetOrigin]) {
    const safeOrigin = tryHttpOrigin(candidate);
    if (!safeOrigin) {
      continue;
    }
    if (!isAdmissibleDeclaredOrigin(safeOrigin)) {
      continue;
    }

    addOrigin(origins, safeOrigin);
  }

  const safeInstallationOrigin = tryHttpOrigin(installationOrigin);
  if (
    safeInstallationOrigin
    && (
      origins.has(safeInstallationOrigin)
      || isAdmissibleDeclaredOrigin(safeInstallationOrigin)
    )
  ) {
    addOrigin(origins, safeInstallationOrigin);
  }

  return origins;
}

/** First-party hostname boundary for installation and index declarations. */
export function isAdmissibleDeclaredOrigin(originHref: string): boolean {
  try {
    const { hostname } = new URL(originHref);
    if (isLocalDevHostname(hostname)) {
      return true;
    }
    if (hostname === 'daoyuan.mayuworld.com' || hostname === 'cdn.daoyuan.mayuworld.com') {
      return true;
    }
    if (hostname.endsWith('.mayuworld.com')) {
      return true;
    }
    if (hostname === 'daoyuan.example.com' || hostname.endsWith('.daoyuan.example.com')) {
      return true;
    }
    if (hostname.endsWith('.vercel.app')) {
      const projectLabel = hostname.slice(0, -('.vercel.app'.length)).split('.')[0] ?? '';
      return projectLabel === 'daoyuan'
        || projectLabel.startsWith('daoyuan-');
    }
    return false;
  } catch {
    return false;
  }
}

export function isLocalDevHostname(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

function addOrigin(origins: Set<string>, value: string): void {
  const safeOrigin = tryHttpOrigin(value);
  if (!safeOrigin) {
    return;
  }

  origins.add(safeOrigin);
  addLocalDevCompanionOrigins(origins, safeOrigin);
}

function addLocalDevCompanionOrigins(origins: Set<string>, origin: string): void {
  try {
    const url = new URL(origin);
    if (!isLocalDevHostname(url.hostname)) {
      return;
    }
    const port = url.port ? `:${url.port}` : '';
    for (const host of ['localhost', '127.0.0.1']) {
      origins.add(`${url.protocol}//${host}${port}`);
    }
  } catch {
    // `origin` was normalized before this helper; keep the policy fail-closed.
  }
}

function tryHttpOrigin(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) {
    return undefined;
  }
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return undefined;
    }
    return url.origin;
  } catch {
    return undefined;
  }
}
