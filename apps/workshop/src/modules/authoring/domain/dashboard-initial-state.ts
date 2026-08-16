import type {
  WorkshopAuthoringDashboardV2,
} from './dashboard';

export type AuthoringDashboardInitialState =
  | Readonly<{
      kind: 'ready';
      sessionKey: string;
      dashboard: WorkshopAuthoringDashboardV2;
    }>
  | Readonly<{
      kind: 'unauthenticated';
      sessionKey: null;
    }>;
