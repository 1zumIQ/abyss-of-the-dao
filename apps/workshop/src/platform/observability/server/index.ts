import 'server-only';

export {
  configureWorkshopServerObservability,
  reportWorkshopServerFailure,
} from './logtape';
export type { WorkshopFailureReporter } from './reporter';
export {
  installWorkshopFailureReporter,
  mapAndReportWorkshopHttpFailure,
  reportProjectedWorkshopFailure,
  reportWorkshopFailure,
} from './reporter';
