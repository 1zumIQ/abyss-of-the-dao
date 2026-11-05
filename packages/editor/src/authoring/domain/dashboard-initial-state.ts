import type { WorkshopAuthoringDashboardPageV1 } from './dashboard-page';

export type AuthoringDashboardInitialState =
  | Readonly<{
      kind: 'ready';
      sessionKey: string;
      dashboard: WorkshopAuthoringDashboardPageV1;
    }>
  | Readonly<{
      kind: 'unauthenticated';
      sessionKey: null;
    }>;
