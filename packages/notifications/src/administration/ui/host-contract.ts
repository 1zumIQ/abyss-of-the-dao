import type { ComponentType, ReactNode } from 'react';

import type { FailureOutcome } from '@daoyuan/monitoring/failure-facts';
import type { RequestFailureReason, RequestFailureStage } from '@daoyuan/monitoring/request-failure';
import type { RequestLifetimeFacts } from '@daoyuan/monitoring/request-lifetime';
import type { DiagnosticsUpload } from '@daoyuan/ui/diagnostics-upload';

/** Transport facts of a failed administration request. */
export type NotificationAdministrationFailureFacts = Readonly<{
  status: number | null;
  code: string | null;
  outcomeUnknown: boolean;
  failureId: string | null;
  reason: RequestFailureReason;
  stage: RequestFailureStage;
}>;

/** The failed request behind those facts, as the client that sent it knows it. */
export type NotificationAdministrationFailedRequest = Readonly<{
  /** The server record's operation name, such as `notifications_messages`. */
  operation: string;
  /** The request path without its query. */
  endpoint: string;
  /** Cloudflare Ray ID of the response, when one arrived. */
  requestId?: string | null;
  /** How long a request that got no response was pending. */
  lifetime?: RequestLifetimeFacts;
  /** The write's known state effect; absent for a read. */
  outcome?: FailureOutcome;
}>;

/** Copyable facts of a failed request, as the delivery presents them. */
export type NotificationAdministrationFailureDetails = Readonly<{
  /** The reference: the diagnostic ID the copied report and any uploaded event share. */
  failureId?: string | null;
  /** The response's server failure ID, when it differs from the reference. */
  serverFailureId?: string | null;
  code?: string | null;
  operation?: string | null;
  stage?: string | null;
  reason?: string | null;
  httpStatus?: number | null;
  outcome?: FailureOutcome | null;
  /** When the failure was first described, in epoch milliseconds. */
  occurredAt?: number | null;
  /** The failed request's error, whose cause chain the report lists by names and codes. */
  error?: unknown;
  /** Sends this failure under the reference once the user turns diagnostics on. */
  upload?: DiagnosticsUpload | null;
}>;

/**
 * The configured delivery's administration surface: its API location, page
 * frame, sign-in and failure presentation, session identity and reporting.
 * Notifications owns the management behavior; the delivery owns these.
 */
export type NotificationAdministrationHost = Readonly<{
  /** Same-origin base path of the administration API. */
  apiPath: string;
  /**
   * The administration page frame with its navigation; `actions` sit at the end of the page head.
   * A page opened from a list names it as `parent`: its label and the list's query string ('' or
   * '?tab=personal'), which the frame links in the crumbs above the title.
   */
  Frame: ComponentType<Readonly<{
    title: string;
    lead: string;
    actions?: ReactNode;
    parent?: Readonly<{ label: string; search: string }>;
    children: ReactNode;
  }>>;
  /** Links an account to the delivery's page for it, where there is one; without it the name is plain text. */
  PersonLink?: ComponentType<Readonly<{ publisherId: string; className?: string; children: ReactNode }>>;
  /**
   * The delivery's loading layer under the frame, in the shape of what is loading: a list, or one
   * notification's editor. It names the page for assistive technology and announces `description`.
   */
  Loading: ComponentType<Readonly<{ title: string; description: string; shape: 'list' | 'record' }>>;
  /**
   * The delivery's side drawer for one item of a long list, so the list keeps its place: an
   * eyebrow and title, the body, and the actions in its footer.
   */
  Drawer: ComponentType<Readonly<{
    open: boolean;
    onOpenChange(open: boolean): void;
    eyebrow?: string;
    title: string;
    closeLabel: string;
    footer?: ReactNode;
    children: ReactNode;
  }>>;
  /**
   * The delivery's state for a read with nothing to show, drawn inside the frame as its other
   * administration pages draw it: the read failed, the session is missing or expired, or the account
   * can't manage notifications. Without `onRetry` the delivery reloads the page.
   */
  DataFailure: ComponentType<Readonly<{ failure: NotificationAdministrationFailureFacts & Error; onRetry?(): void }>>;
  /**
   * A failed refresh over the content it keeps: a note with a retry above it, and its actions paused.
   * `subject` names what is showing, as in "Showing the list from 9:41 AM".
   */
  StaleData: ComponentType<Readonly<{
    failure: NotificationAdministrationFailureFacts | null;
    subject: string;
    onRetry(): void;
    children: ReactNode;
  }>>;
  /** Copyable diagnostics of one failure. */
  FailureDetails: ComponentType<NotificationAdministrationFailureDetails>;
  /** Identity of the signed-in session; management state resets when it changes. */
  useSessionKey(): string | null;
  /**
   * Files a failed request once, by the delivery's own rule for what is reported and what a surface
   * only shows. `error` is the object later handed to `describeFailure` and the data failure states.
   */
  recordFailure(error: NotificationAdministrationFailureFacts & Error, request: NotificationAdministrationFailedRequest): void;
  /**
   * The copyable details of a failure as `recordFailure` filed it, with the per-failure send that
   * uploads it under their reference. `failure` is the same object for every render.
   */
  describeFailure(failure: NotificationAdministrationFailureFacts & Error): NotificationAdministrationFailureDetails;
}>;
