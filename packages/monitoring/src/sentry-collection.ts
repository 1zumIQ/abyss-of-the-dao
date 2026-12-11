import type { ExhaustiveDataCollection, Options } from '@sentry/core';

/** SDK 10's `sendDefaultPii: false` denylist for URL query keys. */
const IDENTIFYING_QUERY_KEY_SNIPPETS = ['forwarded', '-ip', 'remote-', 'via', '-user'];

/**
 * What the SDK may collect by itself, for every DaoYuan reporter. SDK 11
 * collects user info, cookies, headers, HTTP bodies, GenAI and MCP content,
 * database and queue data unless told otherwise; this keeps SDK 10's
 * `sendDefaultPii: false` collection or less:
 *
 * - no user fields, so Relay never infers an IP address;
 * - no cookies, request or response bodies, response headers, GraphQL,
 *   GenAI, MCP, database or queue data, local variables or source lines;
 * - of request headers, only the browser's `User-Agent` and `Referer`, which
 *   SDK 10's HTTP context already sent;
 * - URL query values, except keys that name a client address or user, as in
 *   SDK 10. App sanitizers then redact the query values they keep.
 *
 * `satisfies ExhaustiveDataCollection` fails the typecheck when an SDK update
 * adds a category, so each new one is decided before it is collected.
 */
export const SENTRY_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: { allow: ['user-agent', 'referer'] }, response: false },
  httpBodies: [],
  urlQueryParams: { deny: IDENTIFYING_QUERY_KEY_SNIPPETS },
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  frameContextLines: 0,
} satisfies ExhaustiveDataCollection;

/**
 * Options every DaoYuan reporter shares so the SDK sends error events only:
 * the data collection above, no trace headers on outgoing requests and no
 * client reports. SDK 11 sends Logs and Metrics whenever an API or
 * integration produces them (LogTape's Sentry sink forwards every record it
 * accepts), so both are dropped here. Transactions need no hook: no reporter
 * sets a traces sample rate, so the SDK records no spans. Synthetic stack
 * traces stay off, as in SDK 10, so message and non-`Error` events keep
 * their issue grouping.
 */
export const ERROR_ONLY_SENTRY_OPTIONS = {
  dataCollection: SENTRY_DATA_COLLECTION,
  attachStacktrace: false,
  sendClientReports: false,
  tracePropagationTargets: [],
  beforeSendLog: () => null,
  beforeSendMetric: () => null,
} satisfies Partial<Options>;
