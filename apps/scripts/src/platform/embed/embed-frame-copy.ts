/** Why the frame shows its fallback, as far as the host page can tell. */
export type EmbedFrameFallbackReason =
  | 'missing-source'
  | 'untrusted-source'
  | 'load-error'
  | 'embed-error'
  | 'load-timeout'
  | 'handshake-timeout'
  | 'incompatible-messages';

export type EmbedFrameCopy = {
  frameLabel: string;
  closeFrameLabel: string;
  loadingLabel: string;
  closeLabel: string;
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
  loadingLabel: '正在加载道渊内容…',
  closeLabel: '关闭',
  fallbackTitle: '内容加载失败',
  diagnosticsLabel: '服务与网络状态',
  wikiStatusLabel: 'WIKI 运行状态：',
  currentIpLabel: '当前 IP：',
  statusFrameTitle: 'DaoYuan 服务状态',
  fallbackReasons: {
    'missing-source': '没有提供内容地址。',
    'untrusted-source': '内容地址不是受信任的道渊页面。',
    'load-error': '浏览器无法加载该页面。',
    'embed-error': '页面报告了加载错误。',
    'load-timeout': '页面未能及时加载完成。',
    'handshake-timeout': '页面已加载，但没有及时响应。',
    'incompatible-messages': '页面发送了此组件版本无法识别的消息。请更新组件。',
  },
};

const DEFAULT_EMBED_FRAME_COPY: EmbedFrameCopy = {
  frameLabel: 'DaoYuan content frame',
  closeFrameLabel: 'Close DaoYuan content frame',
  loadingLabel: 'Loading DaoYuan…',
  closeLabel: 'Close',
  fallbackTitle: 'Content could not load',
  diagnosticsLabel: 'Service and network status',
  wikiStatusLabel: 'WIKI status:',
  currentIpLabel: 'Current IP:',
  statusFrameTitle: 'DaoYuan service status',
  fallbackReasons: {
    'missing-source': 'No content address was provided.',
    'untrusted-source': 'The content address is not a trusted DaoYuan page.',
    'load-error': 'The browser could not load the page.',
    'embed-error': 'The page reported a loading error.',
    'load-timeout': 'The page did not finish loading in time.',
    'handshake-timeout': 'The page loaded but did not respond in time.',
    'incompatible-messages': 'The page sent messages this widget version cannot read. Update the widget.',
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
