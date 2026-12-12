/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { translate } from '@daoyuan/i18n/core';
import { messages } from '@/app/workshop/_lib/application-messages';

import DraftEditorSectionLoading from './loading';

describe('DraftEditorSectionLoading', () => {
  it('announces section loading without replacing the persistent editor landmarks', () => {
    render(<DraftEditorSectionLoading />);

    expect(screen.getByRole('status', { name: translate(messages, 'en', 'openingEditorSection2') }))
      .toHaveAttribute('aria-live', 'polite');
    expect(screen.queryByRole('main')).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });
});
