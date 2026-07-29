import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { CloudflareWebAnalytics } from './CloudflareWebAnalytics';

describe('Cloudflare Web Analytics', () => {
  it('renders one configured beacon and stays absent without a token', () => {
    const { container, rerender } = render(<CloudflareWebAnalytics env={{
      DAOYUAN_ENVIRONMENT: 'preview',
      CLOUDFLARE_WEB_ANALYTICS_TOKEN: 'preview-token',
    }} />);

    const beacon = container.querySelector('script[data-cf-beacon]');
    expect(beacon).toHaveAttribute(
      'src',
      'https://static.cloudflareinsights.com/beacon.min.js',
    );
    expect(beacon).toHaveAttribute(
      'data-cf-beacon',
      JSON.stringify({ token: 'preview-token' }),
    );

    rerender(<CloudflareWebAnalytics env={{
      DAOYUAN_ENVIRONMENT: 'development',
    }} />);
    expect(container.querySelector('script[data-cf-beacon]')).toBeNull();
  });
});
