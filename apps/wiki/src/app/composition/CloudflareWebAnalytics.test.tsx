import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { CloudflareWebAnalytics } from './CloudflareWebAnalytics';

// The beacon is server markup; the browser parser, not a client render, loads it.
function renderServerMarkup(env: Readonly<Record<string, string | undefined>>) {
  const container = document.createElement('div');
  container.innerHTML = renderToStaticMarkup(<CloudflareWebAnalytics env={env} />);
  return container;
}

describe('Cloudflare Web Analytics', () => {
  it('renders one configured beacon and stays absent without a token', () => {
    const configured = renderServerMarkup({
      DAOYUAN_ENVIRONMENT: 'preview',
      CLOUDFLARE_WEB_ANALYTICS_TOKEN: 'preview-token',
    });

    const beacons = configured.querySelectorAll('script[data-cf-beacon]');
    expect(beacons).toHaveLength(1);
    expect(beacons[0]).toHaveAttribute(
      'src',
      'https://static.cloudflareinsights.com/beacon.min.js',
    );
    expect(beacons[0]).toHaveAttribute(
      'data-cf-beacon',
      JSON.stringify({ token: 'preview-token' }),
    );

    expect(renderServerMarkup({
      DAOYUAN_ENVIRONMENT: 'development',
    }).querySelector('script[data-cf-beacon]')).toBeNull();
  });
});
