import { runRouteWorkerDeployCli } from '@daoyuan/workers-builds/route-worker';

import { ogRouteWorker } from './route-worker';

void runRouteWorkerDeployCli(ogRouteWorker, process.argv.slice(2));
