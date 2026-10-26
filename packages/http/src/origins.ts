/** Origin normalization for configuration values and browser headers. */
export function normalizeOrigin(value: string | undefined): string | undefined {
  if (!value) return undefined;

  try {
    return new URL(value.trim()).origin;
  } catch {
    return undefined;
  }
}

export function parseOriginList(value: string | undefined): string[] {
  const origins = new Set<string>();

  for (const item of value?.split(',') ?? []) {
    const origin = normalizeOrigin(item);
    if (origin) origins.add(origin);
  }

  return [...origins];
}

/** Parse a browser Origin header; requires an exact origin form (no path/query). */
export function parseBrowserOriginHeader(value: string | null): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed === 'null') return null;
  try {
    const url = new URL(trimmed);
    if (url.username || url.password) return null;
    if (url.origin !== trimmed) return null;
    return url.origin;
  } catch {
    return null;
  }
}
