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
 * Agent and keeping the turn's work, before the turn fails to the Workflow's
 * restart. Think backs off for 1, 2 and 4 seconds.
 */
export const AGENT_TURN_CONTINUATIONS = 3;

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

const MODEL_RETRY_DELAY_SECONDS = 30;

/**
 * Retries of a whole model call once its requests have failed or a reply was
 * lost: durable, and long enough to outlast an upstream outage. A direct model
 * step and an Agent turn share this schedule. An operator's retry of the whole
 * task is the layer above it.
 */
export const AGENT_MODEL_RETRY = Object.freeze({
  limit: 3,
  delay: `${MODEL_RETRY_DELAY_SECONDS} seconds`,
  backoff: 'exponential',
} as const);

/** The wait before a retry of a whole model call, counted from zero; matches how Workflows backs off. */
export function agentModelRetryDelay(retry: number): AgentDuration {
  return `${MODEL_RETRY_DELAY_SECONDS * 2 ** retry} seconds`;
}
