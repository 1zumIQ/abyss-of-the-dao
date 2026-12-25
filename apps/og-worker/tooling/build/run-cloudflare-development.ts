import { runRouteWorkerDevelopment } from '@daoyuan/config/route-worker-development';

import { ogRouteWorker } from './route-worker';

runRouteWorkerDevelopment({ projectRoot: ogRouteWorker.projectRoot, zone: 'og' });
