import 'server-only';

import {
  applauseCatalogRuntime,
  createApplauseHandlers,
  getApplauseRuntimeServices,
  applauseMethodNotAllowed,
} from '@/modules/catalog/applause/server';

export const applauseHandlers = createApplauseHandlers({
  getRuntimeServices: () => getApplauseRuntimeServices(applauseCatalogRuntime),
});

export { applauseMethodNotAllowed };
