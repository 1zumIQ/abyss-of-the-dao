import 'server-only';

/** A duration the Workflows runtime accepts. */
export type AgentDuration = `${number} ${'second' | 'minute'}${'s' | ''}`;

/**
 * Retries of one model request, for a failure before any reply: quick, and
 * inside the running step. A direct gateway call retries through AI Gateway
 * and an Agent turn through the AI SDK.
 */
export const AGENT_MODEL_REQUEST_RETRY = Object.freeze({
  maxAttempts: 3,
  retryDelayMs: 1_000,
  backoff: 'exponential',
} as const);

/**
 * Continuations of one Agent turn after a reply is lost mid-stream, inside the
 * Agent and keeping the turn's work, before Think gives the turn up to the
 * conversation's restart. Think backs off for 1, 2 and 4 seconds.
 */
export const AGENT_TURN_CONTINUATIONS = 3;

/** Think's terminal message, and so its prompt error, for a turn whose continuations ran out. */
export const AGENT_TURN_UNRECOVERED_MESSAGE = 'Agent turn could not recover its lost reply';

const LOST_REPLY_PATTERN = /ECONNRESET|EPIPE|ETIMEDOUT|connection lost|network connection lost|socket connection was closed/iu;

/**
 * Whether a model reply was lost to its connection. Only the messages say so: a
 * relay passes the error on as text, a stream error part may be only text, and
 * the AI SDK hides a broken body behind a generic error whose cause names it.
 * Anything else, such as a bad key, stays a failed turn.
 */
export function agentReplyLost(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < 4 && current != null; depth += 1) {
    if (typeof current === 'string') return LOST_REPLY_PATTERN.test(current);
    if (!(current instanceof Error)) return false;
    if (LOST_REPLY_PATTERN.test(current.message)) return true;
    current = current.cause;
  }
  return false;
}
