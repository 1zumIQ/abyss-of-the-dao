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
  SHARE_LANDING_EXPIRED_TOAST,
  buildExpiredShareLanding,
  resolveCachedDirectShareLanding,
  resolveCachedShortShareLanding,
  resolveDirectShareLanding,
  resolveShortShareLanding,
  searchParamsRecordToURLSearchParams,
  type ExpiredShareLanding,
  type InvalidShareLanding,
  type ReadyShareLanding,
  type ShareLandingInvalidReason,
  type ShareLandingResult,
} from './share-landing';
export {
  resolveShareLandingFromSearchParams,
} from './share-resolution';
export {
  readStoredSharePayload,
  type ShareReader,
} from './share-repository';
