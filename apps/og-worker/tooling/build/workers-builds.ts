import { runRouteWorkerBuildCli } from '@daoyuan/workers-builds/route-worker';

import { ogRouteWorker } from './route-worker';

void runRouteWorkerBuildCli(ogRouteWorker, process.argv.slice(2));
