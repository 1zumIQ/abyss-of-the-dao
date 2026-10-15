/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import DraftEditorSectionLoading from './loading';

describe('DraftEditorSectionLoading', () => {
  it('renders a content-only fallback so the persistent editor shell stays visible', () => {
    render(<DraftEditorSectionLoading />);

    expect(screen.getByRole('status', { name: 'Opening editor section' }))
      .toHaveAttribute('aria-live', 'polite');
    expect(screen.queryByRole('main')).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });
});
