import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import DraftEditorSectionLoading from './loading';

describe('DraftEditorSectionLoading', () => {
  it('renders a content-only fallback so the persistent editor shell stays visible', () => {
    const markup = renderToStaticMarkup(<DraftEditorSectionLoading />);

    expect(markup).toContain('class="c-ed-section-loading"');
    expect(markup).toContain('class="c-ed-section-loading__content"');
    expect(markup).toContain('aria-label="Opening editor section"');
    expect(markup).toContain("Opening editor section…");
    expect(markup).not.toContain('c-skeleton');
    expect(markup).not.toContain('class="c-ed-shell');
    expect(markup).not.toContain('class="l-container');
  });
});
