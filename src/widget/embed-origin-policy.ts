/**
 * Embed / record origin admission policy for the Tavern term widget.
 * Pure hostname rules — no DOM, no install state.
 */

/** Product origins always trusted for embeds (CDN + app multi-homing). */
export const TRUSTED_PRODUCT_ORIGINS: readonly string[] = [
  'https://daoyuan.mayuworld.com',
  'https://cdn.daoyuan.mayuworld.com',
];

/**
 * Build the install-time origin allowlist.
 * Explicit product origins are always trusted. Loader and index-declared origins
 * are admitted only when they pass the hostname policy — a hostile
 * `install({ origin: attacker })` cannot mint permanent embed trust.
 */
export function allowedRecordOrigins(
  loaderOrigin: string,
  canonicalOrigin: string,
  appOrigin: string,
  assetOrigin?: string,
): ReadonlySet<string> {
  const origins = new Set<string>();
  for (const productOrigin of TRUSTED_PRODUCT_ORIGINS) {
    origins.add(productOrigin);
  }

  const safeLoader = tryHttpOrigin(loaderOrigin);
  if (safeLoader && isAdmissibleDeclaredOrigin(safeLoader)) {
    origins.add(safeLoader);
    addLocalDevCompanionOrigins(origins, safeLoader);
  }

  for (const candidate of [canonicalOrigin, appOrigin, assetOrigin]) {
    if (!candidate) {
      continue;
    }
    const safeUrl = tryHttpOrigin(candidate);
    if (!safeUrl || !isAdmissibleDeclaredOrigin(safeUrl)) {
      continue;
    }
    origins.add(safeUrl);
  }

  return origins;
}

/** Hostname policy for loader/index-declared origins (blocks evil.example etc.). */
export function isAdmissibleDeclaredOrigin(originHref: string): boolean {
  try {
    const { hostname } = new URL(originHref);
    if (isLocalDevHostname(hostname)) {
      return true;
    }
    if (hostname === 'daoyuan.mayuworld.com' || hostname === 'cdn.daoyuan.mayuworld.com') {
      return true;
    }
    // First-party / staging preview hosts (CDN → app multi-homing).
    if (hostname.endsWith('.mayuworld.com')) {
      return true;
    }
    if (hostname === 'daoyuan.example.com' || hostname.endsWith('.daoyuan.example.com')) {
      return true;
    }
    // Vercel: require discrete `daoyuan` / `daoyuan-*` project label (not evil-daoyuan).
    if (hostname.endsWith('.vercel.app')) {
      const projectLabel = hostname.slice(0, -('.vercel.app'.length)).split('.')[0] ?? '';
      return projectLabel === 'daoyuan' || projectLabel.startsWith('daoyuan-');
    }
    return false;
  } catch {
    return false;
  }
}

export function isTrustedProductOrigin(origin: string): boolean {
  return (TRUSTED_PRODUCT_ORIGINS as readonly string[]).includes(origin);
}

export function isLocalDevHostname(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

function addLocalDevCompanionOrigins(origins: Set<string>, loaderOrigin: string): void {
  try {
    const url = new URL(loaderOrigin);
    if (!isLocalDevHostname(url.hostname)) {
      return;
    }
    const port = url.port ? `:${url.port}` : '';
    for (const host of ['localhost', '127.0.0.1']) {
      origins.add(`${url.protocol}//${host}${port}`);
    }
  } catch {
    // ignore invalid loader origin
  }
}

function tryHttpOrigin(value: string): string | undefined {
  const trimmed = value.trim();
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
