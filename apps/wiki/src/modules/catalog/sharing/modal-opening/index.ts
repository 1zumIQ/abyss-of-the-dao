'use client';

export {
  ShareLandingInteractionInitializer,
  type ShareLandingInteractionState,
} from './ShareLandingInteractionInitializer';
export {
  consumeShareModalPendingTarget,
  isShareEntryPath,
  queueShareModalPendingTarget,
  SHARE_MODAL_PENDING_TARGET_STORAGE_KEY,
  writeShareModalPendingTarget,
} from './share-modal-handoff';
