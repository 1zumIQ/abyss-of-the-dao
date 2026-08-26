import 'server-only';

export {
  isAuthenticWorkshopBlobConfigurationError as isAuthenticWorkshopBlobProviderRuntimeConfigurationError,
  resolveWorkshopRuntimeBlobConfig as resolveWorkshopBlobProviderConfig,
  WorkshopBlobConfigurationError as WorkshopBlobProviderRuntimeConfigurationError,
} from '@/platform/blob/server/runtime-config';
