/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { StructuredData } from './StructuredData';

describe('StructuredData', () => {
  it('keeps author-controlled HTML, CSS, and scripts inert', () => {
    const html = '<img src=x onerror=alert(1)>';
    const css = '</style><style>body{display:none}</style>';
    const { container } = render(
      <StructuredData
        label="Authored data"
        value={{
          html,
          css,
          regex: '(?=danger)',
        }}
      />,
    );

    expect(screen.getByLabelText('Authored data')).toHaveTextContent(html);
    expect(screen.getByLabelText('Authored data')).toHaveTextContent(css);
    expect(container.querySelector('img, style, script')).toBeNull();
  });
});
