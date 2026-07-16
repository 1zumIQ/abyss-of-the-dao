import { describe, expect, it } from '@jest/globals';
import { resolveEmbedFrameCopy } from './embed-frame-copy';

describe('resolveEmbedFrameCopy', () => {
  it('uses one complete Chinese copy set by default', () => {
    expect(resolveEmbedFrameCopy(undefined)).toEqual({
      loadingLabel: '正在窥探天道…',
      closeLabel: '关闭',
      fallbackTitle: '内容加载失败',
      fallbackDescription: '请关闭面板，稍后再试。',
    });
  });

  it('supports an explicit English frame without mixed-language controls', () => {
    expect(resolveEmbedFrameCopy('en-US')).toEqual({
      loadingLabel: 'Loading DaoYuan…',
      closeLabel: 'Close',
      fallbackTitle: 'Content could not load',
      fallbackDescription: 'Close this panel and try again later.',
    });
  });
});
