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
};

const DEFAULT_EMBED_FRAME_COPY: EmbedFrameCopy = {
  frameLabel: '道渊内容窗口',
  closeFrameLabel: '关闭道渊内容窗口',
  loadingLabel: '正在加载道渊内容…',
  closeLabel: '关闭',
  fallbackTitle: '内容加载失败',
  diagnosticsLabel: '服务与网络状态',
  wikiStatusLabel: 'WIKI 运行状态：',
  currentIpLabel: '当前出口 IP：',
  statusFrameTitle: 'DaoYuan 服务状态',
};

const ENGLISH_EMBED_FRAME_COPY: EmbedFrameCopy = {
  frameLabel: 'DaoYuan content frame',
  closeFrameLabel: 'Close DaoYuan content frame',
  loadingLabel: 'Loading DaoYuan…',
  closeLabel: 'Close',
  fallbackTitle: 'Content could not load',
  diagnosticsLabel: 'Service and network status',
  wikiStatusLabel: 'WIKI status:',
  currentIpLabel: 'Current egress IP:',
  statusFrameTitle: 'DaoYuan service status',
};

/**
 * Resolve one internally consistent copy set for the frame chrome.
 * Chinese remains the product default; public frame consumers may opt into
 * English with `lang="en"` without introducing mixed-language states.
 */
export function resolveEmbedFrameCopy(language: string | null | undefined): EmbedFrameCopy {
  return language?.trim().toLowerCase().startsWith('en')
    ? ENGLISH_EMBED_FRAME_COPY
    : DEFAULT_EMBED_FRAME_COPY;
}
