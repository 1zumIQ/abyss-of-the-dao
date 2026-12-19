export type WorkshopSearchParams = Readonly<Record<string, string | string[] | undefined>>;

export type WorkshopQuerySource = Request | WorkshopSearchParams;

/** Pages receive a bag of strings and arrays. API handlers receive the original query string. */
export function readWorkshopQuery(source: WorkshopQuerySource, allowed: readonly string[]) {
  const values = new Map<string, string>();
  try {
    const fields = source instanceof Request ? new URL(source.url).searchParams : Object.entries(source);
    for (const [key, value] of fields) {
      if (!allowed.includes(key) || values.has(key) || Array.isArray(value)) return null;
      if (value !== undefined) values.set(key, value);
    }
  } catch {
    return null;
  }
  return values;
}

/** The URL owns the decimal spelling. Each list schema owns its range and default. */
export function queryLimit(value: string | undefined) {
  if (value === undefined) return undefined;
  return /^[1-9]\d*$/u.test(value) ? Number(value) : Number.NaN;
}
