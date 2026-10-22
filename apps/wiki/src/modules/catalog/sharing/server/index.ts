import 'server-only';

export {
  DEFAULT_SHARE_MESSAGE,
  DEFAULT_SHARE_REV,
  LEGACY_SHARE_VERSION_KEY,
  normalizeDirectShareText,
  normalizeShareFragment,
  normalizeShareId,
  normalizeShareMessage,
  normalizeShareRev,
} from '@/modules/catalog/sharing/domain';
export {
  createShareLinkForRequest,
} from './create-share';
export {
  resolveCachedDirectShareLanding,
  resolveCachedShortShareLanding,
  searchParamsRecordToURLSearchParams,
  type ReadyShareLanding,
  type ShareLandingResult,
} from './share-landing';
export {
  readStoredSharePayload,
  type ShareReader,
} from './share-repository';
