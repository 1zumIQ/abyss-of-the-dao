import 'server-only';

export {
  createWorkshopAccessPolicy,
  readWorkshopAccess,
  type WorkshopAccessResult,
} from './policy';
export {
  classifyWorkshopAccessRequest,
  createWorkshopAccessProxy,
  WORKSHOP_ACCESS_GATE_DENIED_PATH,
  WORKSHOP_ACCESS_GATE_PREPARING_PATH,
  WORKSHOP_EMBED_ACCESS_GATE_DENIED_PATH,
  WORKSHOP_EMBED_ACCESS_GATE_PREPARING_PATH,
  WORKSHOP_AUTH_SESSION_PATH,
  WORKSHOP_HEALTHZ_PATH,
  WORKSHOP_READINESS_ROOT_PATH,
  WORKSHOP_REGISTRY_DISCOVERY_PATH,
  WORKSHOP_REGISTRY_PACKAGE_LIST_PATH,
  WORKSHOP_WORKFLOW_ROOT_PATH,
  type WorkshopAccessRouteClass,
} from './proxy';
