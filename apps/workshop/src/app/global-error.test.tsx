import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';

import WorkshopGlobalError from './global-error';

it('renders the required global error document without exposing the error', () => {
  const markup = renderToStaticMarkup(
    <WorkshopGlobalError
      error={Object.assign(new Error('private root failure'), {
        digest: 'private-digest',
      })}
      reset={vi.fn()}
    />,
  );

  expect(markup).toContain('<html lang="zh-CN">');
  expect(markup).toContain('<body>');
  expect(markup).toContain('role="alert"');
  expect(markup).not.toMatch(/private root failure|private-digest/u);
});
