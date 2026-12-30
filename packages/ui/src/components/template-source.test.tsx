/** @vitest-environment jsdom */

import '@testing-library/jest-dom/vitest';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { TemplateSourceSwitch } from './template-source';
import { uiMessages } from './ui-messages';

const t = (key: keyof typeof uiMessages.en, parameters?: MessageParameters) => translate(uiMessages, 'en', key, parameters);

describe('TemplateSourceSwitch', () => {
  afterEach(cleanup);

  it('switches between the text for reading and its source', async () => {
    render(<TemplateSourceSwitch source={'<% if (a) { %>\ntext\n<% } %>'}><p>for reading</p></TemplateSourceSwitch>);
    const source = screen.getByRole('button', { name: t('sourceContent') });
    expect(screen.getByText('for reading')).toBeVisible();
    expect(source).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(source);

    expect(source).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('for reading')).toBeNull();
    const viewer = await screen.findByRole('group', { name: t('sourceContent') });
    expect(viewer).toHaveTextContent('<% if (a) { %>');
    expect(viewer).toHaveTextContent(t('codeLines', { count: 3 }));
  });
});
