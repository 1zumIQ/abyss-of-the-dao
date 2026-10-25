import 'server-only';

// The Wiki Worker observes every framework request with the shared render-body observer.
export {
  isDownstreamRenderCancellation,
  readResponseLifecycle as readWikiResponseLifecycle,
  runObservedRequest as runObservedWikiRequest,
} from '@daoyuan/monitoring/response-lifecycle';
