'use client';

export {
  ModalInteractionProvider,
  useModalInteraction,
  useModalInteractionContext,
  type ModalCloseStrategy,
  type ModalInteractionState,
  type ModalInteractionVariant,
} from './ModalInteractionProvider';
export {
  clampModalMediaAspect,
  formatModalMediaAspect,
  getInitialModalImageAspect,
  getInitialModalMediaAspect,
  getModalImageAspect,
  getModalMediaStyle,
  isValidModalImageSize,
  type ModalMediaStyle,
} from './modal-media';
export type { ModalImageSize } from '@/modules/catalog/modal/contracts';
export {
  prefetchFullModalRoute,
  prefetchFullRoute,
  prefetchModalRoute,
  prefetchRoute,
  resetPrefetchedRoutes,
  type RoutePrefetchKind,
} from './prefetch';
export * from './modal-history';
export {
  useModalRouteSession,
  type UseModalRouteSessionInput,
  type UseModalRouteSessionResult,
} from './useModalRouteSession';
export {
  deferModalCleanup,
  lockModalPageScroll,
  lockModalPageScrollWithReplayGuard,
  type DeferredModalCleanup,
} from './modal-page-scroll-lock';
export {
  focusWithoutPageScroll,
  useModalFocusContainment,
  type UseModalFocusContainmentOptions,
} from './useModalFocusContainment';
export { useBackdropDismiss } from './useBackdropDismiss';
export { ModalBackdrop } from './ModalBackdrop';
export {
  RouteModalCoordinatorStateProvider,
  useRouteModalCoordinator,
  useRouteModalOpeningState,
  type ModalOpeningImage,
  type OpenRouteModalInput,
  type RouteModalOpeningState,
} from './RouteModalCoordinator';
