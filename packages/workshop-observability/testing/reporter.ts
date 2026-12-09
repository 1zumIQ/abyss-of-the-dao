import { createSanitizedWorkshopFailure, markWorkshopErrorReported, rememberWorkshopFailureId } from '../src/failure/sanitizer';
import type {
  SanitizedWorkshopFailure,
  WorkshopFailureContext,
} from '../src/failure/contract';
import { writeWorkshopReporterSlot } from '../src/server/reporter-slot';

/** One failure the code under test reported. */
export type CapturedWorkshopFailure = Readonly<{
  error: unknown;
  context: WorkshopFailureContext;
  /** The record the production reporter would write; `null` for a failure it rejects or already reported. */
  failure: SanitizedWorkshopFailure | null;
}>;

const captured: CapturedWorkshopFailure[] = [];

/**
 * A Workshop reporter for tests. It projects each failure as the production
 * reporter does, with a real failure ID, so responses carry the ID of a
 * record; it writes nothing to the console and keeps what it reported for the
 * test to assert. Production installs a reporter on every entry, so tests run
 * with one too.
 */
export function installCapturingWorkshopReporter(): void {
  // The slot, not the server reporter module: a setup file must not load the
  // tracing provider before a test mocks the runtime it imports.
  writeWorkshopReporterSlot((error, context) => {
    let failure = createSanitizedWorkshopFailure(error, 'cloudflare-worker', context, 'test');
    // As in production, an error is recorded once, at its highest level.
    if (failure !== null && markWorkshopErrorReported(error, failure.level)) failure = null;
    if (failure !== null) rememberWorkshopFailureId(error, failure.failureId);
    captured.push(Object.freeze({ error, context, failure }));
    return failure;
  });
}

/** What was reported since the last reset, in order. */
export function capturedWorkshopFailures(): readonly CapturedWorkshopFailure[] {
  return [...captured];
}

/** Forgets the captured failures; the shared setup calls it before each test. */
export function resetCapturedWorkshopFailures(): void {
  captured.length = 0;
}

/**
 * Removes any installed reporter, as in an isolate whose entry point bypassed
 * its wrapper; the reporter's own fallback then records the failure.
 */
export function uninstallWorkshopFailureReporter(): void {
  writeWorkshopReporterSlot(undefined);
}
