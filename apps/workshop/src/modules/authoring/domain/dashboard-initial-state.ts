import type {
  WorkshopAuthoringDashboardV1,
} from './dashboard';

export type AuthoringDashboardInitialState =
  | Readonly<{
      kind: 'ready';
      sessionKey: string;
      dashboard: WorkshopAuthoringDashboardV1;
    }>
  | Readonly<{
      kind: 'unauthenticated';
      sessionKey: null;
    }>;
