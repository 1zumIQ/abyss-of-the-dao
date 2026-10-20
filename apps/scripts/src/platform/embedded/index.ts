export {
  findAccessibleParentWindow,
  type ParentWindowPredicate,
} from './parent-window';
export { injectWindowModule } from './window-module';
export { IFRAME_LOCAL_NETWORK_PERMISSIONS } from './iframe-permissions';
export {
  createExternalAuthHostBridge,
  isAllowedExternalAuthStartUrl,
  isTauriTavernHost,
  normalizeHttpOrigin,
  type ExternalAuthHostBridge,
  type ExternalAuthHostBridgeOptions,
} from './external-auth-host';
