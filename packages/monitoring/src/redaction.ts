// Signed URLs carry credentials in their query; the origin and path stay diagnostic.
const URL_QUERY = /(https?:\/\/[^\s?#"'`<>]*)\?[^\s#"'`<>]*/giu;

/** Telemetry text with every http(s) URL query replaced by `?[Redacted]`. */
export function redactUrlQueries(value: string): string {
  return value.replace(URL_QUERY, '$1?[Redacted]');
}

/**
 * Drizzle query errors append bound values to the statement in their message.
 * Returns the statement-only message for such an error, otherwise undefined.
 */
export function parameterizedQueryMessage(error: object, message: string): string | undefined {
  const query: unknown = Object.getOwnPropertyDescriptor(error, 'query')?.value;
  const params: unknown = Object.getOwnPropertyDescriptor(error, 'params')?.value;
  if (typeof query !== 'string' || !Array.isArray(params)) return undefined;
  const statement = `Failed query: ${query}`;
  return message.startsWith(`${statement}\nparams: `) ? statement : undefined;
}
