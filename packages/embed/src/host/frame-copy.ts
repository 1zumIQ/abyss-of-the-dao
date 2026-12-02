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
  statusFrameTitle: 'DaoYuan 服务状态',
  fallbackReasons: {
    'missing-source': '未提供内容地址。',
    'untrusted-source': '不是受信任的道渊页面。',
    'region-unavailable': '当前网络环境下无法访问详情页，请切换网络后重试。',
    'load-error': '浏览器无法加载页面。',
    'embed-error': '页面报告了加载错误。',
    'load-timeout': '页面未能及时响应。',
    'incompatible-messages': '此组件版本无法识别页面消息，请更新组件。',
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
  statusFrameTitle: 'DaoYuan service status',
  fallbackReasons: {
    'missing-source': 'No content address provided.',
    'untrusted-source': 'Not a trusted DaoYuan page.',
    'region-unavailable': 'This detail page is unavailable on your current network. Switch networks and retry.',
    'load-error': 'The browser couldn’t load the page.',
    'embed-error': 'The page reported a loading error.',
    'load-timeout': 'The page did not respond in time.',
    'incompatible-messages': 'The page sent messages this widget can’t read. Update the widget.',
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
