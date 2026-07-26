/** @vitest-environment jsdom */

import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { WorkshopNavIcon } from './WorkshopNavIcon';

describe('WorkshopNavIcon', () => {
  it('keeps the settings gear centered without distorting its outline', () => {
    const { container } = render(<WorkshopNavIcon name="settings" />);
    const icon = container.querySelector('svg');
    const center = icon?.querySelector('circle');
    const outline = icon?.querySelector('path');

    expect(icon).toHaveAttribute('viewBox', '0 0 24 24');
    expect(center).toHaveAttribute('cx', '12');
    expect(center).toHaveAttribute('cy', '12');
    expect(outline).not.toHaveAttribute('transform');
  });
});
