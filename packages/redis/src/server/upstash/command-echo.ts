import 'server-only';

import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';

/**
 * Where an error message starts repeating the command: the Upstash SDK's HTTP
 * failure suffix and Redis's reply to a command it does not know. Keys and
 * values carry one-time grants, session tokens and attempt IDs.
 */
const COMMAND_ECHOES = [', command was: ', ', with args beginning with:'] as const;
/**
 * The SDK quotes up to 200 characters of an unparseable response body, and the
 * `SyntaxError` it keeps as the cause quotes the body again.
 */
const RESPONSE_ECHO_NAME = 'UpstashJSONParseError';

function ownValue(target: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  return descriptor !== undefined && 'value' in descriptor ? descriptor.value : undefined;
}

function redactedMessage(error: object, causeOfResponseEcho: boolean, operation: string): string | undefined {
  if (ownValue(error, 'name') === RESPONSE_ECHO_NAME) {
    return `Unable to parse response body (${operation} response redacted)`;
  }
  if (causeOfResponseEcho) return `Invalid JSON (${operation} response redacted)`;
  const message = ownValue(error, 'message');
  if (typeof message !== 'string') return undefined;
  const echoes = COMMAND_ECHOES.map((marker) => message.indexOf(marker)).filter((index) => index >= 0);
  return echoes.length === 0
    ? undefined
    : `${message.slice(0, Math.min(...echoes))} (${operation} command redacted)`;
}

function define(target: object, key: string, value: string): void {
  Object.defineProperty(target, key, { value, writable: true, configurable: true, enumerable: false });
}

/** Replaces the message and the stack header that V8 formats from it; keeps the frames. */
function rewrite(error: object, message: string): void {
  const name = String((error as { name?: unknown }).name);
  const header = (text: string | undefined) => (text === undefined || text === '' ? name : `${name}: ${text}`);
  const original = ownValue(error, 'message');
  const originalHeader = header(typeof original === 'string' ? original : undefined);
  const stack: unknown = (error as { stack?: unknown }).stack;
  const frames = typeof stack === 'string' && stack.startsWith(originalHeader)
    ? stack.slice(originalHeader.length) : '';
  define(error, 'message', message);
  define(error, 'stack', `${header(message)}${frames}`);
}

/**
 * Removes command and response echoes from a Redis failure and the causes its
 * report covers, in place: the error keeps its identity, class, name, frames
 * and every other property, so failure classification keeps working. The
 * `operation` label stands in for the command. An error that cannot be
 * rewritten is replaced by an error of the same name without detail.
 */
export function redactCommandEcho(error: unknown, operation: string): unknown {
  const chain: object[] = [];
  try {
    let current = error;
    let causeOfResponseEcho = false;
    while (typeof current === 'object' && current !== null
      && chain.length <= REPORTED_FAILURE_LIMITS.causes && !chain.includes(current)) {
      chain.push(current);
      const message = redactedMessage(current, causeOfResponseEcho, operation);
      if (message !== undefined) rewrite(current, message);
      causeOfResponseEcho = ownValue(current, 'name') === RESPONSE_ECHO_NAME;
      current = ownValue(current, 'cause');
    }
    return error;
  } catch {
    const replacement = new Error(`Redis operation failed (${operation} error redacted)`);
    try {
      const name = ownValue(chain[0]!, 'name');
      if (typeof name === 'string') define(replacement, 'name', name);
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A name that cannot be read leaves the replacement's generic name; the redacted replacement is still returned.
    } catch {}
    return replacement;
  }
}
