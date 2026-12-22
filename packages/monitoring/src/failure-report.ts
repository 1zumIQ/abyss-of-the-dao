import { failureLabel, type FailureOutcome } from '@daoyuan/monitoring/failure-facts';
import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';

/**
 * The one diagnostic block a user copies from any DaoYuan failure surface:
 * fixed English labels in a fixed order, so support reads every report the
 * same way and searches the reference in Sentry and Workers Logs. It never
 * carries an error message, response body or user content: only audited
 * labels, IDs, numbers and the names, codes and Zod issue paths of the cause
 * chain. Browser-safe and dependency-free, so widget bundles can share it.
 */

/** A fact the owning surface adds after the shared fields, such as `Package`. */
export type FailureReportFact = readonly [label: string, value: string | number | null | undefined];

export type FailureReportInput = Readonly<{
  /** The failure ID this report, its Sentry event and its Workers Logs record share. */
  reference?: string | null;
  /**
   * Render digest of a server-rendered failure. The server's record holds it,
   * so it replaces `reference`, which would be a browser ID that matches nothing.
   */
  renderDigest?: string | null;
  /** The producing app or widget, such as `workshop`, `wiki` or `tavern`. */
  app?: string | null;
  /** Where the failure was observed, such as `browser`, `worker` or `tavern`. */
  runtime?: string | null;
  /** Build or release identity of the producer. */
  release?: string | null;
  /** When the failure was observed; rendered in UTC to the second. */
  time?: Date | number | null;
  /** The owner's fixed operation name. */
  operation?: string | null;
  /** The deepest known step of that operation that failed. */
  stage?: string | null;
  /** The owner's specific failure reason. */
  reason?: string | null;
  /** The shared dependency that failed below the operation, when it names itself. */
  component?: string | null;
  /** The stable error code, such as an HTTP error envelope's code. */
  code?: string | null;
  /** The known state effect, in the words the record and the Sentry tag use. */
  outcome?: FailureOutcome | null;
  /** HTTP status of the response that failed, when one arrived. */
  httpStatus?: number | null;
  /** The server failure ID of that response; listed only when it differs from `reference`. */
  serverFailureId?: string | null;
  /** Cloudflare Ray ID of that response, which locates its Worker invocation. */
  rayId?: string | null;
  /** One user action across runtimes. */
  actionId?: string | null;
  /** Surface-specific facts, in the owner's order, after the shared fields. */
  facts?: readonly FailureReportFact[];
  /** The failed value; its cause chain is summarized by names, codes and Zod issues. */
  error?: unknown;
}>;

/** Every label of the shared fields, in report order. A shipped copy contract: support reads these. */
export const FAILURE_REPORT_LABELS = Object.freeze({
  reference: 'Diagnostic ID',
  renderDigest: 'Render digest',
  app: 'App',
  runtime: 'Runtime',
  release: 'Release',
  time: 'Time (UTC)',
  operation: 'Operation',
  stage: 'Stage',
  reason: 'Reason',
  component: 'Component',
  code: 'Code',
  outcome: 'Outcome',
  httpStatus: 'HTTP status',
  serverFailureId: 'Server diagnostic ID',
  rayId: 'Ray ID',
  actionId: 'Action ID',
  error: 'Error',
  cause: 'Cause',
} as const);

/** A failure ID, or the 32-digit host trace a Tavern surface prints as one. */
const FAILURE_ID = /^[0-9a-f]{32}$|^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const PLACEHOLDER_FAILURE_ID = '00000000-0000-4000-8000-000000000000';
const RAY_ID = /^[0-9a-f]{16}(?:-[A-Z]{3})?$/u;
/** A React render digest: unsigned 32-bit decimal, as `renderDigestSchema` in `/failure-reference` reads it. */
const RENDER_DIGEST = /^[0-9]{1,10}$/u;
const FACT_LABEL = /^[A-Z][A-Za-z0-9 ()-]{0,47}$/u;
const ERROR_NAME = /^[A-Za-z_$][A-Za-z0-9_$.]{0,63}$/u;
const PATH_KEY = /^[A-Za-z_$][A-Za-z0-9_$-]{0,47}$/u;
const MAX_ZOD_ISSUES = 3;
const MAX_PATH_SEGMENTS = 8;

/** A failure ID that may identify a record, or null. */
function failureId(value: unknown): string | null {
  return typeof value === 'string' && FAILURE_ID.test(value) && value !== PLACEHOLDER_FAILURE_ID
    ? value.toLowerCase()
    : null;
}

function label(value: unknown): string | null {
  return failureLabel(value) ?? null;
}

function factValue(value: unknown): string | null {
  // Counts, sizes and durations: a negative or fractional value is a defect, not a fact.
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? String(value) : null;
  return label(value);
}

function httpStatus(value: unknown): string | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599 ? String(value) : null;
}

function utcTime(value: unknown): string | null {
  const time = value instanceof Date ? value.getTime() : value;
  if (typeof time !== 'number' || !Number.isFinite(time)) return null;
  try {
    return `${new Date(time).toISOString().slice(0, 19)}Z`;
  } catch {
    return null;
  }
}

/** Reads an own data property without running getters a hostile or cross-realm value may define. */
function own(value: object, key: string): unknown {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return descriptor !== undefined && 'value' in descriptor ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

/** Reads `name`, which errors usually inherit from their prototype, without invoking accessors. */
function errorName(value: object): string | null {
  try {
    let target: object | null = value;
    for (let depth = 0; target !== null && depth < 8; depth += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(target, 'name');
      if (descriptor !== undefined) {
        return 'value' in descriptor && typeof descriptor.value === 'string' && ERROR_NAME.test(descriptor.value)
          ? descriptor.value
          : null;
      }
      target = Object.getPrototypeOf(target) as object | null;
    }
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A revoked proxy or exotic error has no readable name; the copied report omits the name rather than failing to format.
  } catch {}
  return null;
}

function zodPath(path: unknown): string {
  if (!Array.isArray(path) || path.length === 0) return '(root)';
  const segments = path.slice(0, MAX_PATH_SEGMENTS).map((key: unknown, index) => {
    if (typeof key === 'number' && Number.isSafeInteger(key) && key >= 0) return `[${key}]`;
    if (typeof key === 'string' && PATH_KEY.test(key)) return index === 0 ? key : `.${key}`;
    // Record keys can be user content; keep the position only.
    return '[<key>]';
  }).join('');
  return path.length > MAX_PATH_SEGMENTS ? `${segments}…` : segments;
}

function zodIssues(value: object): string | null {
  const issues = own(value, 'issues');
  if (!Array.isArray(issues) || issues.length === 0) return null;
  const parts = issues.slice(0, MAX_ZOD_ISSUES).map((issue: unknown) => {
    if (typeof issue !== 'object' || issue === null) return 'issue';
    const code = label(own(issue, 'code'));
    return `${zodPath(own(issue, 'path'))} ${code ?? 'issue'}`;
  });
  const more = issues.length - parts.length;
  return `${parts.join('; ')}${more > 0 ? `; +${more} more` : ''}`;
}

/**
 * One link of a cause chain: the error's name, its `code` property and, for a
 * Zod error, its first issue paths and codes. Never the message.
 */
function describeLink(value: unknown): string {
  if (typeof value !== 'object' || value === null) {
    return value === undefined || value === null ? `non-error (${String(value)})` : `non-error (${typeof value})`;
  }
  const name = errorName(value) ?? 'Object';
  const code = own(value, 'code');
  const codeLabel = typeof code === 'number' && Number.isSafeInteger(code) ? String(code) : label(code);
  const issues = zodIssues(value);
  return [name, codeLabel === null ? null : `[${codeLabel}]`, issues === null ? null : `(${issues})`]
    .filter((part) => part !== null)
    .join(' ');
}

/**
 * The failed value and its causes, one summary each, nearest first; at most
 * the reported error plus Sentry's linked-error limit, without cycles.
 */
export function summarizeFailureCauses(error: unknown): string[] {
  const links: string[] = [];
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (links.length <= REPORTED_FAILURE_LIMITS.causes) {
    links.push(describeLink(current));
    if (typeof current !== 'object' || current === null) break;
    seen.add(current);
    const next = own(current, 'cause');
    if (next === undefined || seen.has(next)) break;
    current = next;
  }
  return links;
}

/**
 * The canonical copied report. Fields that are absent or fail their format
 * check are left out rather than truncated, so the report never shows a
 * partial ID or free text. Returns an empty string when nothing about the
 * failure itself is known, even if the producer's app and release are.
 */
export function formatFailureReport(input: FailureReportInput): string {
  const lines: string[] = [];
  // The producer's app, runtime, release and time describe no failure on their own.
  let describesFailure = false;
  const push = (key: keyof typeof FAILURE_REPORT_LABELS, value: string | null) => {
    if (value === null) return;
    lines.push(`${FAILURE_REPORT_LABELS[key]}: ${value}`);
    if (key !== 'app' && key !== 'runtime' && key !== 'release' && key !== 'time') describesFailure = true;
  };
  const renderDigest = typeof input.renderDigest === 'string' && RENDER_DIGEST.test(input.renderDigest)
    ? input.renderDigest
    : null;
  const reference = renderDigest === null ? failureId(input.reference) : null;
  const serverFailureId = failureId(input.serverFailureId);
  push('reference', reference);
  push('renderDigest', renderDigest);
  push('app', label(input.app));
  push('runtime', label(input.runtime));
  push('release', label(input.release));
  push('time', utcTime(input.time));
  push('operation', label(input.operation));
  push('stage', label(input.stage));
  push('reason', label(input.reason));
  push('component', label(input.component));
  push('code', label(input.code));
  push('outcome', label(input.outcome));
  push('httpStatus', httpStatus(input.httpStatus));
  push('serverFailureId', serverFailureId === reference ? null : serverFailureId);
  push('rayId', typeof input.rayId === 'string' && RAY_ID.test(input.rayId) ? input.rayId : null);
  push('actionId', label(input.actionId));
  for (const [factLabel, value] of input.facts ?? []) {
    const formatted = factValue(value);
    if (FACT_LABEL.test(factLabel) && formatted !== null) {
      lines.push(`${factLabel}: ${formatted}`);
      describesFailure = true;
    }
  }
  if (input.error !== undefined) {
    const [failed, ...causes] = summarizeFailureCauses(input.error);
    push('error', failed ?? null);
    causes.forEach((cause, index) => { lines.push(`${FAILURE_REPORT_LABELS.cause} ${index + 1}: ${cause}`); });
  }
  return describesFailure ? lines.join('\n') : '';
}

/** Joins the reports of several failures shown together, one block each. */
export function joinFailureReports(reports: readonly string[]): string {
  return reports.filter((report) => report.length > 0).join('\n\n');
}
