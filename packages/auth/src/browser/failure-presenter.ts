import type {
  AuthAdapterFailure,
  AuthNavigation,
  AuthSessionTransport,
  AuthSurface,
  AuthTerminalPresentation,
} from './types';

type PresentationContext = Readonly<{
  operation?: 'logout';
  surface: AuthSurface;
  navigation: AuthNavigation | null;
  session: AuthSessionTransport | null;
}>;

function presentCapabilityProbeFailure(
  failure: Exclude<AuthAdapterFailure, { kind: 'capability-unavailable' }>,
): AuthTerminalPresentation | null {
  if (!('stage' in failure) || failure.stage !== 'capability-probe') return null;
  switch (failure.reason) {
    case 'network':
    case 'response-interrupted':
      return {
        severity: 'error',
        messageKey: 'probeNetwork',
        actions: ['retry-current-stage'],
      };
    case 'deadline-exceeded':
      return {
        severity: 'error',
        messageKey: 'probeTimeout',
        actions: ['retry-current-stage'],
      };
    case 'server-unavailable':
      return {
        severity: 'error',
        messageKey: 'probeUnavailable',
        actions: ['retry-current-stage'],
      };
    case 'response-not-json':
      return {
        severity: 'error',
        messageKey: 'probeUnreadable',
        actions: ['refresh-page'],
      };
    case 'invalid-schema':
      return {
        severity: 'error',
        messageKey: 'probeInvalid',
        actions: ['refresh-page'],
      };
    case 'unsupported-schema':
      return {
        severity: 'error',
        messageKey: 'probeUnsupported',
        actions: ['refresh-page', 'update-host'],
      };
    case 'invalid-request':
      return {
        severity: 'error',
        messageKey: 'probeInvalidRequest',
        actions: ['refresh-page'],
      };
    case 'unauthorized':
      return {
        severity: 'error',
        messageKey: 'probeUnauthorized',
        actions: ['refresh-page'],
      };
    case 'forbidden':
      return {
        severity: 'error',
        messageKey: 'probeForbidden',
        actions: ['refresh-page'],
      };
    case 'unexpected-http-status':
      return {
        severity: 'error',
        messageKey: 'probeFailed',
        actions: ['retry-current-stage'],
      };
    case 'invalid-oauth-state':
    case 'invalid-credential':
    case 'navigation-unavailable':
    case 'cookie-missing':
    case 'session-invalid':
    case 'session-superseded':
    case 'storage-unavailable':
    case 'reauth-required':
    case 'consumer-not-authorized':
    case 'resource-unauthorized':
    case 'rate-limited':
      return null;
  }
}

export function presentAuthFailure(
  failure: AuthAdapterFailure,
  context: PresentationContext,
): AuthTerminalPresentation {
  if (failure.kind === 'capability-unavailable') {
    return failure.reason === 'cookie-roundtrip-missed'
      ? {
          severity: 'error',
          messageKey: 'tavernStorageUnavailable',
          actions: ['open-top-level-workshop'],
        }
      : {
          severity: 'error',
          messageKey: 'hostUnsupported',
          actions: ['open-top-level-workshop', 'update-host'],
        };
  }

  if (context.operation === 'logout') {
    return failure.reason === 'storage-unavailable'
      ? {
          severity: 'error',
          messageKey: 'logoutStorageUnavailable',
          actions: ['update-host', 'retry-current-stage'],
        }
      : {
          severity: 'error',
          messageKey: 'logoutUnconfirmed',
          actions: ['retry-current-stage'],
        };
  }

  const probePresentation = presentCapabilityProbeFailure(failure);
  if (probePresentation) return probePresentation;

  switch (failure.reason) {
    case 'network':
    case 'response-interrupted':
      return {
        severity: 'error',
        messageKey: 'network',
        actions: ['retry-current-stage'],
      };
    case 'deadline-exceeded':
      return {
        severity: 'error',
        messageKey: failure.stage === 'session-confirmation'
          ? 'sessionTimeout'
          : 'authorizationTimeout',
        actions: ['restart-login'],
      };
    case 'server-unavailable':
      return {
        severity: 'error',
        messageKey: 'serviceUnavailable',
        actions: ['retry-current-stage'],
      };
    case 'invalid-request':
      return {
        severity: 'error',
        messageKey: 'requestExpired',
        actions: ['restart-login'],
      };
    case 'unauthorized':
      return {
        severity: 'error',
        messageKey: 'attemptExpired',
        actions: ['restart-login'],
      };
    case 'forbidden':
      return {
        severity: 'error',
        messageKey: 'continuationUnavailable',
        actions: ['refresh-page'],
      };
    case 'response-not-json':
    case 'invalid-schema':
    case 'unsupported-schema':
      return {
        severity: 'error',
        messageKey: 'resultMissing',
        actions: ['refresh-page'],
      };
    case 'unexpected-http-status':
      return {
        severity: 'error',
        messageKey: 'requestFailed',
        actions: ['refresh-page'],
      };
    case 'navigation-unavailable':
      if (context.navigation === 'external-browser') {
        return {
          severity: 'error',
          messageKey: 'systemBrowserUnavailable',
          actions: ['retry-current-stage', 'update-host'],
        };
      }
      return {
        severity: 'error',
        messageKey: 'popupBlocked',
        actions: ['allow-popup', 'open-top-level-workshop'],
      };
    case 'cookie-missing':
      return context.navigation === 'external-browser'
        ? {
            severity: 'error',
            messageKey: 'tauriSessionStorageFailed',
            actions: ['update-host', 'restart-login'],
          }
        : {
            severity: 'error',
            messageKey: 'browserSessionStorageFailed',
            actions: ['adjust-cookie-settings', 'restart-login'],
          };
    case 'session-invalid':
    case 'session-superseded':
    case 'invalid-oauth-state':
      return {
        severity: 'error',
        messageKey: 'sessionInactive',
        actions: ['restart-login'],
      };
    case 'invalid-credential':
      return failure.stage === 'credential-establishment'
        ? {
            severity: 'error',
            messageKey: 'sessionSynchronizationFailed',
            actions: ['restart-login'],
          }
        : {
            severity: 'error',
            messageKey: 'signInFailed',
            actions: ['restart-login'],
          };
    case 'storage-unavailable':
      return {
        severity: 'error',
        messageKey: 'credentialStorageUnavailable',
        actions: ['update-host', 'retry-current-stage'],
      };
    case 'reauth-required':
      return {
        severity: 'info',
        messageKey: 'credentialsExpired',
        actions: ['restart-login'],
      };
    case 'consumer-not-authorized':
      return {
        severity: 'error',
        messageKey: 'permissionMissing',
        actions: ['restart-login'],
      };
    case 'resource-unauthorized':
      return {
        severity: 'error',
        messageKey: 'authorizationRejected',
        actions: ['retry-current-stage'],
      };
    case 'rate-limited':
      return {
        severity: 'error',
        messageKey: 'rateLimited',
        actions: ['retry-current-stage'],
      };
  }
}

export function presentUserCancelled(): AuthTerminalPresentation {
  return {
    severity: 'info',
    messageKey: 'cancelled',
    actions: ['none'],
  };
}
