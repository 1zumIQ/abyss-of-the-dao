import 'server-only';

type RequestHeaders = Headers | Readonly<Record<
  string,
  string | readonly string[] | undefined
>>;

export type WorkshopRequestIdentitySource = Readonly<{
  headers: RequestHeaders;
}>;

export function readWorkshopRequestHeader(
  source: WorkshopRequestIdentitySource,
  name: string,
): string | null {
  try {
    if (source.headers instanceof Headers) return source.headers.get(name);
    const entry = Object.entries(source.headers).find(
      ([key]) => key.toLowerCase() === name,
    )?.[1];
    if (typeof entry === 'string') return entry;
    if (!Array.isArray(entry) || entry.length !== 1) return null;
    const first: unknown = entry[0];
    return typeof first === 'string' ? first : null;
  } catch {
    // The identity only labels a report; a header source that cannot be read leaves the label out.
    return null;
  }
}
