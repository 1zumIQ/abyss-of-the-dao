import { describe, expect, it } from '@jest/globals';
import { renderToStaticMarkup } from 'react-dom/server';

import { StructuredData } from './StructuredData';

describe('StructuredData', () => {
  it('keeps author-controlled HTML, CSS, and scripts inert', () => {
    const markup = renderToStaticMarkup(
      <StructuredData
        label="安全内容"
        value={{
          html: '<img src=x onerror="alert(1)">',
          css: '</style><style>body{display:none}</style>',
          regex: '(?=danger)',
        }}
      />,
    );

    expect(markup).toContain(
      '&lt;img src=x onerror=\\&quot;alert(1)\\&quot;&gt;',
    );
    expect(markup).toContain('&lt;/style&gt;&lt;style&gt;body{display:none}&lt;/style&gt;');
    expect(markup).not.toContain('<img');
    expect(markup).not.toContain('<style>');
    expect(markup).not.toContain('dangerouslySetInnerHTML');
  });
});
