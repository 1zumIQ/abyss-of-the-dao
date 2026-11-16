/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PackageTypeBadge } from './PackageTypeBadge';

describe('PackageTypeBadge', () => {
  it('names the type briefly on covers and in full where a work is introduced', () => {
    const view = render(<PackageTypeBadge type="mod" />);
    expect(screen.getByText('MOD')).toBeVisible();

    view.rerender(<PackageTypeBadge type="dlc" />);
    expect(screen.getByText('DLC')).toBeVisible();

    view.rerender(<PackageTypeBadge label="long" type="mod" />);
    expect(screen.getByText('Community MOD')).toBeVisible();

    view.rerender(<PackageTypeBadge label="long" type="dlc" />);
    expect(screen.getByText('Official DLC')).toBeVisible();
  });
});
