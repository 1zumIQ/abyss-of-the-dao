import { describe, expect, it } from '@jest/globals';
import { renderToStaticMarkup } from 'react-dom/server';

import { ReviewPage } from './review-page';

describe('ReviewPage navigation', () => {
  it('makes package governance discoverable from the reviewer workspace', () => {
    const markup = renderToStaticMarkup(
      <ReviewPage lead="审核内容" title="审核队列" />,
    );

    expect(markup).toContain('href="/workshop/admin/packages"');
    expect(markup).toContain('内容治理');
  });
});
