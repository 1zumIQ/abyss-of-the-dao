import * as Data from 'effect/Data';

import type { RequestFailureReason } from '@daoyuan/monitoring/request-failure';

import {
  NotificationRequestError,
  type NotificationRequestOperation,
  type NotificationTransportFailureReason,
} from './notification-request-error';

/** The ticket endpoint could not be reached or answered something other than a ticket or 401. */
export class NotificationTicketUnavailable extends Data.TaggedError('NotificationTicketUnavailable')<{
  readonly reason: RequestFailureReason | 'timeout';
  /** What the answer said about itself; absent when none arrived. */
  readonly status?: number;
  readonly failureId?: string | null;
  readonly rayId?: string | null;
  readonly cause?: unknown;
}> {}

/** The server refused this browser's session; the channel stops for good. */
export class NotificationSessionEnded extends Data.TaggedError('NotificationSessionEnded') {}

/** A connection attempt that had what it needed and still opened no socket. */
export class NotificationHandshakeFailed extends Data.TaggedError('NotificationHandshakeFailed')<{
  readonly reason: 'socket-blocked' | 'handshake-timeout' | 'handshake-refused';
  /** The close code, as in {@link NotificationConnectionLost}. */
  readonly code?: number;
  readonly cause?: unknown;
}> {}

/**
 * What a close code says, for the codes the Worker, its platform and browsers
 * send. A peer's own close text is never read.
 */
const CLOSE_REASONS = {
  1000: 'closed-normally',
  1001: 'going-away',
  1006: 'closed-abnormally',
  1007: 'frame-refused',
  1009: 'frame-refused',
  1011: 'server-error',
  1012: 'service-restart',
  1013: 'too-many-connections',
} as const satisfies Readonly<Record<number, string>>;

type CloseReason = (typeof CLOSE_REASONS)[keyof typeof CLOSE_REASONS] | 'closed-otherwise';

export function closeReason(code: number): CloseReason {
  return (CLOSE_REASONS as Readonly<Record<number, CloseReason>>)[code] ?? 'closed-otherwise';
}

/** An open socket that closed or stopped answering. */
export class NotificationConnectionLost extends Data.TaggedError('NotificationConnectionLost')<{
  readonly reason: CloseReason | 'unresponsive';
  /** The close code; copied reports print an error's `code` beside its name. */
  readonly code?: number;
}> {}

export type NotificationConnectionFailure =
  | NotificationSessionEnded
  | NotificationTicketUnavailable
  | NotificationHandshakeFailed
  | NotificationConnectionLost;

/**
 * A request that got no answer because of its connection. An ended session is
 * the server's 401. A refused ticket's status, failure ID and Ray ID become
 * the request's, so its report resolves to the server's record.
 */
export function connectionRequestError(
  operation: NotificationRequestOperation,
  reason: NotificationTransportFailureReason,
  failure?: NotificationConnectionFailure,
): NotificationRequestError {
  if (failure?._tag === 'NotificationSessionEnded') {
    return new NotificationRequestError('UNAUTHENTICATED', 401, { reason: 'http-status', operation });
  }
  const ticket = failure?._tag === 'NotificationTicketUnavailable' ? failure : undefined;
  return new NotificationRequestError('UNAVAILABLE', ticket?.status ?? null, {
    reason,
    operation,
    failureId: ticket?.failureId,
    rayId: ticket?.rayId,
    cause: failure,
  });
}
