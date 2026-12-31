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

/** A deployment's reporter is configured only when its flag is exactly `true` and the DSN is valid. */
export function readEnabledSentryDsn(
  enabled: string | undefined,
  dsn: string | undefined,
): string | null {
  if (enabled !== 'true') return null;
  return parseSentryDsn(dsn);
}
