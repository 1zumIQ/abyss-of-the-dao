import 'server-only';

import {
  createApplauseHandlers,
  getApplauseRuntimeServices,
  applauseMethodNotAllowed,
} from '@/modules/catalog/applause/server';
import { applauseCatalogRuntime } from '@/modules/catalog/applause/server';

export const applauseHandlers = createApplauseHandlers({
  getRuntimeServices: () => getApplauseRuntimeServices(applauseCatalogRuntime),
});

export { applauseMethodNotAllowed };
