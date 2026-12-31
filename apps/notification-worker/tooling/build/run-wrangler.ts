import { runRouteWorkerDeployCli } from '@daoyuan/workers-builds/route-worker';

import { notificationRouteWorker } from './route-worker';

void runRouteWorkerDeployCli(notificationRouteWorker, process.argv.slice(2));
