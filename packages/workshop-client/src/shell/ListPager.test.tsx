/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { translate } from '@daoyuan/i18n/core';

import { ListPager } from './ListPager';
import { messages } from './messages';

const t = (key: keyof typeof messages.en) => translate(messages, 'en', key);

describe('ListPager', () => {
  it('renders nothing for a single page without a caption', () => {
    render(
      <ListPager
        nextAvailable={false}
        onNext={() => undefined}
        onPrevious={() => undefined}
        previousAvailable={false}
      />,
    );

    expect(screen.queryByRole('button', { name: t('pagerlabels.previousPage') })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t('pagerlabels.nextPage') })).not.toBeInTheDocument();
  });

  it('keeps a captioned single page visible with both directions disabled', () => {
    render(
      <ListPager
        caption="Showing up to 12 / 12"
        nextAvailable={false}
        onNext={() => undefined}
        onPrevious={() => undefined}
        previousAvailable={false}
      />,
    );

    expect(screen.getByText('Showing up to 12 / 12')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('pagerlabels.previousPage') })).toBeDisabled();
    expect(screen.getByRole('button', { name: t('pagerlabels.nextPage') })).toBeDisabled();
  });

  it('disables only the unavailable direction and fires the other one', () => {
    const onNext = vi.fn();
    const onPrevious = vi.fn();
    render(
      <ListPager
        nextAvailable
        onNext={onNext}
        onPrevious={onPrevious}
        previousAvailable={false}
      />,
    );

    expect(screen.getByRole('button', { name: t('pagerlabels.previousPage') })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: t('pagerlabels.nextPage') }));
    expect(onNext).toHaveBeenCalledOnce();
    expect(onPrevious).not.toHaveBeenCalled();
  });

  it('disables both directions while a page read is pending', () => {
    render(
      <ListPager
        nextAvailable
        onNext={() => undefined}
        onPrevious={() => undefined}
        pending
        previousAvailable
      />,
    );

    expect(screen.getByRole('button', { name: t('pagerlabels.previousPage') })).toBeDisabled();
    expect(screen.getByRole('button', { name: t('pagerlabels.nextPage') })).toBeDisabled();
  });

  it('uses segment wording for text fragment paging', () => {
    render(
      <ListPager
        labels="segment"
        nextAvailable
        onNext={() => undefined}
        onPrevious={() => undefined}
        previousAvailable={false}
      />,
    );

    expect(screen.getByRole('button', { name: t('pagerlabels.previousSection') })).toBeDisabled();
    expect(screen.getByRole('button', { name: t('pagerlabels.nextSection') })).toBeEnabled();
  });
});
