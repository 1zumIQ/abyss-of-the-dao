import { ownValue } from '@daoyuan/monitoring/failure-facts';

// Signed URLs carry credentials in their query; the origin and path stay diagnostic.
const URL_QUERY = /(https?:\/\/[^\s?#"'`<>]*)\?[^\s#"'`<>]*/giu;

/** Telemetry text with every http(s) URL query replaced by `?[Redacted]`. */
export function redactUrlQueries(value: string): string {
  return value.replace(URL_QUERY, '$1?[Redacted]');
}

/**
 * The words that name a credential property; a space stands for an optional
 * separator. Records and Sentry events match them differently on purpose, so
 * a new word is added here and each keeps its own reach.
 */
const CREDENTIAL_WORDS = [
  'authorization', 'cookie', 'password', 'secret', 'token', 'api key',
  'credential', 'private key', 'session key', 'signature',
] as const;
const CONTAINS_CREDENTIAL = new RegExp(CREDENTIAL_WORDS.map(word => word.replace(' ', '[-_]?')).join('|'), 'iu');
const ENDS_WITH_CREDENTIAL = new RegExp(`(?:${CREDENTIAL_WORDS.map(word => word.replace(' ', '')).join('|')})$`, 'iu');

/** Workers Logs: any property whose name contains a credential word. */
export function containsCredentialName(key: string): boolean {
  return CONTAINS_CREDENTIAL.test(key);
}

/** Sentry: only a property named after its credential value, so counters such as `tokenCount` stay readable. */
export function endsWithCredentialName(key: string): boolean {
  return ENDS_WITH_CREDENTIAL.test(key.replaceAll(/[-_]/gu, ''));
}

/**
 * Drizzle query errors append bound values to the statement in their message.
 * Returns the statement-only message for such an error, otherwise undefined.
 */
export function parameterizedQueryMessage(error: object, message: string): string | undefined {
  const query: unknown = ownValue(error, 'query');
  const params: unknown = ownValue(error, 'params');
  if (typeof query !== 'string' || !Array.isArray(params)) return undefined;
  const statement = `Failed query: ${query}`;
  return message.startsWith(`${statement}\nparams: `) ? statement : undefined;
}
