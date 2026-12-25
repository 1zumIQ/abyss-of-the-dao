import { runRouteWorkerBuildCli } from '@daoyuan/workers-builds/route-worker';

import { notificationRouteWorker } from './route-worker';

void runRouteWorkerBuildCli(notificationRouteWorker, process.argv.slice(2));
