export type EmbedFrameCopy = {
  loadingLabel: string;
  closeLabel: string;
  fallbackTitle: string;
  fallbackDescription: string;
  diagnosticsLabel: string;
  statusFrameTitle: string;
};

const DEFAULT_EMBED_FRAME_COPY: EmbedFrameCopy = {
  loadingLabel: '正在窥探天道…',
  closeLabel: '关闭',
  fallbackTitle: '内容加载失败',
  fallbackDescription: '请关闭面板，稍后再试。',
  diagnosticsLabel: '服务与网络状态',
  statusFrameTitle: 'DaoYuan 服务状态',
};

const ENGLISH_EMBED_FRAME_COPY: EmbedFrameCopy = {
  loadingLabel: 'Loading DaoYuan…',
  closeLabel: 'Close',
  fallbackTitle: 'Content could not load',
  fallbackDescription: 'Close this panel and try again later.',
  diagnosticsLabel: 'Service and network status',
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
