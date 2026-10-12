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
      return {
        severity: 'error',
        message: '无法连接登录能力检测服务。请检查网络后重试。',
        actions: ['retry-current-stage'],
      };
    case 'deadline-exceeded':
      return {
        severity: 'error',
        message: '登录能力检测超时。请重试。',
        actions: ['retry-current-stage'],
      };
    case 'server-unavailable':
      return {
        severity: 'error',
        message: '登录能力检测服务暂时不可用。请稍后重试。',
        actions: ['retry-current-stage'],
      };
    case 'response-not-json':
      return {
        severity: 'error',
        message: '登录能力检测返回了无法读取的内容。请刷新页面后重试。',
        actions: ['refresh-page'],
      };
    case 'invalid-schema':
      return {
        severity: 'error',
        message: '登录能力检测结果已损坏。请刷新页面后重试。',
        actions: ['refresh-page'],
      };
    case 'unsupported-schema':
      return {
        severity: 'error',
        message: '当前页面版本过旧，无法识别登录能力检测结果。请刷新或更新后重试。',
        actions: ['refresh-page', 'update-host'],
      };
    case 'invalid-request':
      return {
        severity: 'error',
        message: '这次登录能力检测请求无效。请刷新页面后重试。',
        actions: ['refresh-page'],
      };
    case 'unauthorized':
      return {
        severity: 'error',
        message: '登录能力检测请求未被服务接受。请刷新页面后重试。',
        actions: ['refresh-page'],
      };
    case 'forbidden':
      return {
        severity: 'error',
        message: '当前页面不允许执行登录能力检测。请从官方页面重新打开。',
        actions: ['refresh-page'],
      };
    case 'unexpected-http-status':
      return {
        severity: 'error',
        message: '登录能力检测请求失败。请稍后重试。',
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
          message: '当前酒馆环境无法保存 Workshop 登录状态，暂时无法完成登录。',
          actions: ['open-top-level-workshop'],
        }
      : {
          severity: 'error',
          message: '当前宿主不支持嵌入登录。',
          actions: ['open-top-level-workshop', 'update-host'],
        };
  }

  if (context.operation === 'logout' && failure.reason !== 'storage-unavailable') {
    return {
      severity: 'error',
      message: '未能确认退出，当前登录状态可能仍然有效。请重试。',
      actions: ['retry-current-stage'],
    };
  }

  const probePresentation = presentCapabilityProbeFailure(failure);
  if (probePresentation) return probePresentation;

  switch (failure.reason) {
    case 'network':
      return {
        severity: 'error',
        message: '暂时无法连接登录服务。请检查网络后再试。',
        actions: ['retry-current-stage'],
      };
    case 'deadline-exceeded':
      return {
        severity: 'error',
        message: failure.stage === 'session-confirmation'
          ? '确认登录状态超时。请重新登录；若尚未打开 Discord 授权页，无需等待授权结果。'
          : '等待授权结果超时。请确认已完成 Discord 授权，然后重新登录。',
        actions: ['restart-login'],
      };
    case 'server-unavailable':
      return {
        severity: 'error',
        message: '登录服务暂时不可用，请稍后再试。',
        actions: ['retry-current-stage'],
      };
    case 'invalid-request':
      return {
        severity: 'error',
        message: '这次登录请求已经失效，请重新登录。',
        actions: ['restart-login'],
      };
    case 'unauthorized':
      return {
        severity: 'error',
        message: '这次登录已经失效，请重新登录。',
        actions: ['restart-login'],
      };
    case 'forbidden':
      return {
        severity: 'error',
        message: '当前页面无法继续登录。请刷新页面后再试。',
        actions: ['refresh-page'],
      };
    case 'response-not-json':
    case 'invalid-schema':
    case 'unsupported-schema':
      return {
        severity: 'error',
        message: '登录结果没有正确传回来。请刷新页面后再试。',
        actions: ['refresh-page'],
      };
    case 'unexpected-http-status':
      return {
        severity: 'error',
        message: '登录请求没有成功。请刷新页面后再试。',
        actions: ['refresh-page'],
      };
    case 'navigation-unavailable':
      if (context.navigation === 'external-browser') {
        return {
          severity: 'error',
          message: 'TauriTavern 没能打开系统浏览器。请再试一次。',
          actions: ['retry-current-stage', 'update-host'],
        };
      }
      return {
        severity: 'error',
        message: '登录弹窗被阻止。请允许此网站打开弹窗，或改用顶层登录。',
        actions: ['allow-popup', 'open-top-level-workshop'],
      };
    case 'cookie-missing':
      return context.navigation === 'external-browser'
        ? {
            severity: 'error',
            message: 'Discord 授权已完成，但 TauriTavern 没能保存登录状态。请更新 TauriTavern 或系统 WebView 后再试。',
            actions: ['update-host', 'restart-login'],
          }
        : {
            severity: 'error',
            message: 'Discord 授权已完成，但浏览器没能保存登录状态。请允许网站保存登录信息后再试。',
            actions: ['adjust-cookie-settings', 'restart-login'],
          };
    case 'session-invalid':
    case 'session-superseded':
    case 'invalid-oauth-state':
      return {
        severity: 'error',
        message: 'Discord 授权已完成，但登录状态没有生效。请重新登录。',
        actions: ['restart-login'],
      };
    case 'invalid-credential':
      return failure.stage === 'credential-establishment'
        ? {
            severity: 'error',
            message: '登录状态没有同步成功，请重新登录。',
            actions: ['restart-login'],
          }
        : {
            severity: 'error',
            message: '登录未能完成，请稍后重新登录。',
            actions: ['restart-login'],
          };
    case 'storage-unavailable':
      return {
        severity: 'error',
        message: '当前环境无法安全保存登录凭据。请更新系统 WebView 或宿主后重试。',
        actions: ['update-host', 'retry-current-stage'],
      };
    case 'reauth-required':
      return {
        severity: 'info',
        message: '本地登录凭据已失效，请重新使用 Discord 登录。',
        actions: ['restart-login'],
      };
    case 'consumer-not-authorized':
      return {
        severity: 'error',
        message: '当前登录凭据没有这项权限。请明确重新登录后再试。',
        actions: ['restart-login'],
      };
    case 'resource-unauthorized':
      return {
        severity: 'error',
        message: '服务端没有接受这次授权请求。请稍后重试。',
        actions: ['retry-current-stage'],
      };
    case 'rate-limited':
      return {
        severity: 'error',
        message: '请求过于频繁，请稍后再试。',
        actions: ['retry-current-stage'],
      };
  }
}

export function presentUserCancelled(): AuthTerminalPresentation {
  return {
    severity: 'info',
    message: '已取消 Discord 登录',
    actions: ['none'],
  };
}
