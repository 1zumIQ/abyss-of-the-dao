import type { WorkshopAuthoringDashboardV1 } from './dashboard';
import type { WorkshopAuthoringDashboardPageV1 } from './dashboard-page';

export type AuthoringDashboardInitialState =
  | Readonly<{
      kind: 'ready';
      sessionKey: string;
      dashboard: WorkshopAuthoringDashboardPageV1 | WorkshopAuthoringDashboardV1;
    }>
  | Readonly<{
      kind: 'unauthenticated';
      sessionKey: null;
    }>;
