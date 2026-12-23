/** Why the frame shows its fallback, as far as the host page can tell. */
export type EmbedFrameFallbackReason =
  | 'missing-source'
  | 'untrusted-source'
  | 'region-unavailable'
  | 'load-error'
  | 'embed-error'
  | 'load-timeout'
  | 'incompatible-messages';

export type EmbedFrameCopy = {
  frameLabel: string;
  closeFrameLabel: string;
  loadingLabel: string;
  closeLabel: string;
  retryLabel: string;
  fallbackTitle: string;
  diagnosticsLabel: string;
  wikiStatusLabel: string;
  currentIpLabel: string;
  ipCheckAlt: string;
  statusFrameTitle: string;
  fallbackReasons: Readonly<Record<EmbedFrameFallbackReason, string>>;
};

const CHINESE_EMBED_FRAME_COPY: EmbedFrameCopy = {
  frameLabel: '道渊内容窗口',
  closeFrameLabel: '关闭道渊内容窗口',
  loadingLabel: '正在加载道渊…',
  closeLabel: '关闭',
  retryLabel: '重试',
  fallbackTitle: '内容加载失败',
  diagnosticsLabel: '服务与网络状态',
  wikiStatusLabel: 'WIKI 运行状态：',
  currentIpLabel: '当前 IP：',
  ipCheckAlt: '当前 IP 地址',
  statusFrameTitle: '道渊服务状态',
  fallbackReasons: {
    'missing-source': '未提供内容地址。',
    'untrusted-source': '不是受信任的道渊页面。',
    'region-unavailable': '当前网络环境下无法访问详情页，请切换网络后重试。',
    'load-error': '浏览器无法加载页面。',
    'embed-error': '页面加载出错，请重试。',
    'load-timeout': '页面未能及时响应。',
    'incompatible-messages': '嵌入页面与当前应用版本不兼容，请更新应用后重新打开。',
  },
};

const DEFAULT_EMBED_FRAME_COPY: EmbedFrameCopy = {
  frameLabel: 'DaoYuan content frame',
  closeFrameLabel: 'Close DaoYuan content frame',
  loadingLabel: 'Loading DaoYuan…',
  closeLabel: 'Close',
  retryLabel: 'Retry',
  fallbackTitle: 'Couldn’t load content',
  diagnosticsLabel: 'Service and network status',
  wikiStatusLabel: 'WIKI status:',
  currentIpLabel: 'Current IP:',
  ipCheckAlt: 'Current IP address',
  statusFrameTitle: 'DaoYuan service status',
  fallbackReasons: {
    'missing-source': 'No content address provided.',
    'untrusted-source': 'Not a trusted DaoYuan page.',
    'region-unavailable': 'This detail page is unavailable on your current network. Switch networks and retry.',
    'load-error': 'The browser couldn’t load the page.',
    'embed-error': 'The page failed to load. Retry.',
    'load-timeout': 'The page didn’t respond in time.',
    'incompatible-messages': 'The embedded page and its host use incompatible versions. Update the host and reopen the page.',
  },
};

/**
 * Resolve one internally consistent copy set for the frame chrome.
 * English is the default; public consumers may opt into Chinese with `lang="zh"`.
 */
export function resolveEmbedFrameCopy(language: string | null | undefined): EmbedFrameCopy {
  return language?.trim().toLowerCase().startsWith('zh')
    ? CHINESE_EMBED_FRAME_COPY
    : DEFAULT_EMBED_FRAME_COPY;
}
