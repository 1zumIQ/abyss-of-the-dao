import 'server-only';

export {
  isAuthenticWorkshopR2ConfigurationError as isAuthenticWorkshopBlobProviderRuntimeConfigurationError,
  resolveWorkshopR2RuntimeConfig as resolveWorkshopBlobProviderConfig,
  WorkshopR2ConfigurationError as WorkshopBlobProviderRuntimeConfigurationError,
} from '@/platform/blob/server/r2-runtime-config';
