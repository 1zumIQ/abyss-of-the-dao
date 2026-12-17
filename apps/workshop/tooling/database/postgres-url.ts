/** Read a PostgreSQL endpoint without exposing credentials in a validation error. */
export function readPostgresUrl(connectionString: string | undefined) {
  if (typeof connectionString !== 'string') return null;
  try {
    const url = new URL(connectionString);
    if (!['postgres:', 'postgresql:'].includes(url.protocol)
      || !url.username || !url.password || !url.hostname || url.pathname === '/' || url.hash) {
      return null;
    }
    return { connectionString, url, pooled: url.hostname.includes('-pooler.') };
  } catch {
    return null;
  }
}

/** Node clients address one decoded database name. */
export function postgresDatabaseName(url: URL) {
  try {
    const name = decodeURIComponent(url.pathname.slice(1));
    return name.includes('/') || name.includes('\0') ? null : name;
  } catch {
    return null;
  }
}
