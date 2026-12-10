import 'server-only';

import type { WorkshopFailureReporter } from '@daoyuan/workshop-observability/failure/contract';

/**
 * The isolate's one Workshop reporter slot. It imports nothing that runs, so
 * the test reporter can fill it without loading the server reporter's
 * tracing and runtime dependencies.
 */
const reporterSymbol = Symbol.for('daoyuan.workshop.failure-reporter');

type ReporterGlobal = typeof globalThis & {
  [reporterSymbol]?: WorkshopFailureReporter;
};

export function writeWorkshopReporterSlot(reporter: WorkshopFailureReporter | undefined): void {
  if (reporter === undefined) Reflect.deleteProperty(globalThis, reporterSymbol);
  else (globalThis as ReporterGlobal)[reporterSymbol] = reporter;
}

export function readWorkshopReporterSlot(): WorkshopFailureReporter | undefined {
  return (globalThis as ReporterGlobal)[reporterSymbol];
}
