// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { translate } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';
import { ScrollTopButton } from './scroll-top';

const button = { name: translate(uiMessages, 'en', 'backToTop') };

function scrollPageTo(y: number) {
  vi.stubGlobal('scrollY', y);
  act(() => { fireEvent.scroll(window); });
}

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => { run(0); return 0; });
  render(<ScrollTopButton className="" from={240} />);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('shows only once the page has scrolled past its distance', () => {
  scrollPageTo(240);
  expect(screen.queryByRole('button', button)).not.toBeInTheDocument();
  scrollPageTo(241);
  expect(screen.getByRole('button', button)).toBeInTheDocument();
});

it.each([['smoothly', false, 'smooth'], ['at once under reduced motion', true, 'auto']] as const)('returns to the top %s', (_, reduced, behavior) => {
  vi.stubGlobal('matchMedia', () => ({ matches: reduced, addEventListener() {}, removeEventListener() {} }));
  const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  scrollPageTo(600);
  fireEvent.click(screen.getByRole('button', button));
  expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior });
});
