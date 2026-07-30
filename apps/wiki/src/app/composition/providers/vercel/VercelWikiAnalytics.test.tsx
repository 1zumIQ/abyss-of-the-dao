import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BeforeSend, BeforeSendEvent } from '@vercel/analytics/next';

import {
  MODAL_OPEN_SAMPLE_RATE,
  VercelWikiAnalytics,
  createVercelWikiAnalyticsBeforeSend,
} from './VercelWikiAnalytics';

const analyticsMock = vi.hoisted(() => vi.fn());
const trackMock = vi.hoisted(() => vi.fn());

vi.mock('@vercel/analytics/next', () => ({
  Analytics: (props: unknown) => {
    analyticsMock(props);
    return null;
  },
}));

vi.mock('@vercel/analytics', () => ({
  track: trackMock,
}));

function pageview(path: string): BeforeSendEvent {
  return {
    type: 'pageview',
    url: new URL(path, 'https://daoyuan.example').toString(),
  };
}

describe('Vercel Wiki Analytics policy', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['/modal/v52/characters/%E6%9E%97%E8%8B%A5%E6%82%A0', 'character'],
    ['/modal/v52/lore/%E5%8A%BF%E5%8A%9B/10-%E9%81%93%E5%AE%97', 'lore'],
    ['/v51/modal/v52/characters/%E6%9E%97%E8%8B%A5%E6%82%A0', 'character'],
    ['/v51/modal/v52/lore/%E5%8A%BF%E5%8A%9B/10-%E9%81%93%E5%AE%97', 'lore'],
    ['/changelog/(..)v52/characters/%E6%9E%97%E8%8B%A5%E6%82%A0', 'character'],
    ['/changelog/(..)v52/lore/%E5%8A%BF%E5%8A%9B/10-%E9%81%93%E5%AE%97', 'lore'],
  ] as const)('filters modal pageview %s', (path, kind) => {
    const trackModalOpen = vi.fn();
    const beforeSend = createVercelWikiAnalyticsBeforeSend({
      random: () => 0,
      trackModalOpen,
    });

    expect(beforeSend(pageview(`${path}?q=%E6%9E%97#detail`))).toBeNull();
    expect(trackModalOpen).toHaveBeenCalledOnce();
    expect(trackModalOpen).toHaveBeenCalledWith(kind);
  });

  it('samples modal opens at ten percent', () => {
    const trackModalOpen = vi.fn();
    const sampledBeforeSend = createVercelWikiAnalyticsBeforeSend({
      random: () => MODAL_OPEN_SAMPLE_RATE - Number.EPSILON,
      trackModalOpen,
    });
    const skippedBeforeSend = createVercelWikiAnalyticsBeforeSend({
      random: () => MODAL_OPEN_SAMPLE_RATE,
      trackModalOpen,
    });

    expect(sampledBeforeSend(
      pageview('/modal/v52/characters/%E6%9E%97'),
    )).toBeNull();
    expect(skippedBeforeSend(
      pageview('/modal/v52/characters/%E8%8B%A5%E6%82%A0'),
    )).toBeNull();
    expect(trackModalOpen).toHaveBeenCalledOnce();
  });

  it('preserves non-modal pageviews and custom events', () => {
    const trackModalOpen = vi.fn();
    const beforeSend = createVercelWikiAnalyticsBeforeSend({
      random: () => 0,
      trackModalOpen,
    });
    const events: BeforeSendEvent[] = [
      pageview('/embed/v52/characters/%E6%9E%97'),
      pageview('/embed/modal/v52/characters/%E6%9E%97'),
      pageview('/v52/characters/%E6%9E%97'),
      pageview('/v52'),
      {
        type: 'event',
        url: 'https://daoyuan.example/modal/v52/characters/%E6%9E%97',
      },
    ];

    for (const event of events) expect(beforeSend(event)).toBe(event);
    expect(trackModalOpen).not.toHaveBeenCalled();
  });

  it('wires sampled modal opens into Vercel Analytics', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    render(<VercelWikiAnalytics />);

    const props = analyticsMock.mock.calls.at(-1)?.[0] as
      | { beforeSend?: BeforeSend }
      | undefined;
    expect(props?.beforeSend).toBeTypeOf('function');
    expect(props?.beforeSend?.(
      pageview('/modal/v52/characters/%E6%9E%97'),
    )).toBeNull();
    expect(trackMock).toHaveBeenCalledWith('modal_open_sampled', {
      kind: 'character',
      sample_rate: 0.1,
    });
  });
});
