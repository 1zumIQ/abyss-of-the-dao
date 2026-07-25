import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import DraftEditorSectionLoading from './loading';

describe('DraftEditorSectionLoading', () => {
  it('renders a content-only fallback so the persistent editor shell stays visible', () => {
    const markup = renderToStaticMarkup(<DraftEditorSectionLoading />);

    expect(markup).toContain('class="c-ed-section-loading"');
    expect(markup).toContain('aria-label="正在读取编辑分区"');
    expect(markup).not.toContain('class="c-ed-shell');
    expect(markup).not.toContain('class="l-container');
  });
});
