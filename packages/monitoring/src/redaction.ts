// Signed URLs carry credentials in their query; the origin and path stay diagnostic.
const URL_QUERY = /(https?:\/\/[^\s?#"'`<>]*)\?[^\s#"'`<>]*/giu;

/** Telemetry text with every http(s) URL query replaced by `?[Redacted]`. */
export function redactUrlQueries(value: string): string {
  return value.replace(URL_QUERY, '$1?[Redacted]');
}
