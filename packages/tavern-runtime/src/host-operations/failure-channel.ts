import { createConsoleHostFailureReporter, type HostFailureDiagnostics, type HostFailureReporter } from './report';

/**
 * The Workshop controller's consented failure reporter, which it installs on
 * its Tavern page. Bundles without a Sentry SDK or a consent source (the
 * bootstrap, Character Creator, Term Widget) hand failures to it. The key and
 * this call shape are shipped v1: older and newer controllers read it, so a
 * change only adds optional fields that an older reader ignores.
 */
export const WORKSHOP_FAILURE_REPORTER_KEY = Symbol.for('daoyuan.workshop.tavern.sentry-reporter.v1');

export type WorkshopFailureReporterBridge = (
  operation: string,
  error: unknown,
  actionId?: string,
  diagnostics?: HostFailureDiagnostics,
) => void;

/**
 * The diagnostics field that carries the reference the surface already
 * printed. A controller that reads it reports under that ID; an older one
 * keeps it in the event's `diagnostics` context.
 */
const FORWARDED_FAILURE_ID_FIELD = 'failureId';

/** The shape of {@link createHostTraceId}: the ID a Tavern surface prints for a failure. */
const hostTraceIdPattern = /^[0-9a-f]{32}$/u;

function isHostTraceId(value: unknown): value is string {
  return typeof value === 'string' && hostTraceIdPattern.test(value);
}

/** The failure ID a surface forwarded, or undefined when absent or malformed. */
export function readForwardedFailureId(diagnostics: unknown): string | undefined {
  try {
    if (typeof diagnostics !== 'object' || diagnostics === null) return undefined;
    const value: unknown = Reflect.get(diagnostics, FORWARDED_FAILURE_ID_FIELD);
    return isHostTraceId(value) ? value : undefined;
  } catch {
    // Diagnostics from another realm that cannot be read forward no ID.
    return undefined;
  }
}

/** This window, then its accessible ancestors: the controller lives on the Tavern page. */
function* candidateWindows(start: Window | undefined): Generator<Window> {
  let current = start;
  const seen = new Set<Window>();
  while (current !== undefined && current !== null && !seen.has(current)) {
    seen.add(current);
    yield current;
    let parent: Window | undefined;
    try {
      parent = current.parent;
    } catch {
      // A parent this window may not read ends the search.
      return;
    }
    current = parent === current ? undefined : parent;
  }
}

function findReporterBridge(start: Window | undefined): WorkshopFailureReporterBridge | undefined {
  for (const candidate of candidateWindows(start)) {
    try {
      const bridge: unknown = Reflect.get(candidate, WORKSHOP_FAILURE_REPORTER_KEY);
      if (typeof bridge === 'function') return bridge as WorkshopFailureReporterBridge;
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Reading a cross-origin ancestor throws; such a window cannot hold the controller, so the search moves on.
    } catch {
      // A cross-origin ancestor cannot hold the controller.
    }
  }
  return undefined;
}

export type ForwardedFailure = Readonly<{
  operation: string;
  error: unknown;
  /** The ID the surface printed; the event's `daoyuan.failure_id`. */
  failureId: string;
  actionId?: string;
  diagnostics?: HostFailureDiagnostics;
}>;

/**
 * Hands a failure to the installed controller's reporter, which sends it only
 * while the authenticated Workshop frame has granted consent. Without a
 * controller, or an older one, the failure stays local. Never throws.
 */
export function forwardToWorkshopFailureReporter(start: Window | undefined, failure: ForwardedFailure): void {
  try {
    const bridge = findReporterBridge(start);
    if (bridge === undefined) return;
    bridge(failure.operation, failure.error, failure.actionId, {
      ...failure.diagnostics,
      [FORWARDED_FAILURE_ID_FIELD]: failure.failureId,
    });
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- The bridge is the failure's only remote channel, so its own failure has nowhere to go; every caller has already logged the failure and its ID to the Console.
  } catch {
    // Remote diagnostics never replace the failure the surface handles.
  }
}

export type SurfaceFailureReporterOptions = Readonly<{
  /** The Console prefix, such as `DaoYuan Character Creator`. */
  label: string;
  /**
   * Prefixes the reported operation unless the operation already names the
   * surface by its last word, as `creator session` does for `character creator`.
   */
  surface?: string;
  /** The surface's window, resolved per report; its Tavern page holds the controller. */
  start: () => Window | undefined;
  /** Facts the controller's event cannot know, such as the surface's own build. */
  diagnostics?: () => HostFailureDiagnostics;
}>;

/**
 * A surface's failure owner: the Console line with the trace it prints, then
 * the controller's consented reporter under that same trace.
 */
export function createSurfaceFailureReporter(options: SurfaceFailureReporterOptions): HostFailureReporter {
  const logLocally = createConsoleHostFailureReporter(options.label);
  return (report) => {
    logLocally(report);
    let start: Window | undefined;
    let surfaceDiagnostics: HostFailureDiagnostics | undefined;
    try {
      start = options.start();
      surfaceDiagnostics = options.diagnostics?.();
    } catch {
      // A closed surface has no window to forward from; the Console already has the failure.
      return;
    }
    const diagnostics = report.diagnostics === undefined && surfaceDiagnostics === undefined
      ? undefined
      : { ...surfaceDiagnostics, ...report.diagnostics };
    forwardToWorkshopFailureReporter(start, {
      operation: options.surface === undefined ? report.operation : surfaceOperation(options.surface, report.operation),
      error: report.error,
      failureId: report.traceId,
      ...(report.actionId === undefined ? {} : { actionId: report.actionId }),
      ...(diagnostics === undefined ? {} : { diagnostics }),
    });
  };
}

/** The operation a surface's failure is reported under, which its copied report states too. */
export function surfaceOperation(surface: string, operation: string): string {
  const name = surface.trim().split(/\s+/u).at(-1)?.toLowerCase();
  const named = name !== undefined && name !== ''
    && operation.toLowerCase().split(/[\s_-]+/u).includes(name);
  return named ? operation : `${surface} ${operation}`;
}
