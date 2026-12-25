import { developmentPortOffset } from '@daoyuan/config/development-ports';
import { runRouteWorkerDevelopment } from '@daoyuan/config/route-worker-development';

import { notificationRouteWorker } from './route-worker';

runRouteWorkerDevelopment({
  projectRoot: notificationRouteWorker.projectRoot,
  zone: 'notifications',
  variables: (wikiLocal) => {
    // Wiki's listener. The launcher sets it when it shifts every port; otherwise it
    // is Wiki's local origin, not a Preview origin a cloud environment may set.
    const shifted = developmentPortOffset(process.env) !== 0 ? process.env.DAOYUAN_AUTH_ORIGIN : undefined;
    return { DAOYUAN_AUTH_ORIGIN: shifted || wikiLocal.DAOYUAN_AUTH_ORIGIN || 'http://127.0.0.1:3000' };
  },
});
