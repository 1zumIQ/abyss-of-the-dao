/** @vitest-environment jsdom */

import { translate } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { messages } from '../messages';
import { PromptDialog } from './PromptDialog';

const label = 'File path';
const pathError = '路径需要以 .css 结尾。';
const confirmButton = () => screen.getByRole('button', { name: translate(messages, 'en', 'promptdialogcontent.confirm') });
const pathInput = () => screen.getByRole('textbox', { name: label });
const errorTone = translate(uiMessages, 'en', 'error');
const viewError = { name: translate(uiMessages, 'en', 'viewFeedback', { label, tone: errorTone }) };

function renderPrompt(onConfirm = vi.fn(), validate?: (value: string) => string | null) {
  render(
    <PromptDialog
      open
      onOpenChange={() => undefined}
      title="新建样式文件"
      description="输入草稿内的新样式文件路径。"
      label={label}
      initialValue="assets/"
      validate={validate}
      onConfirm={onConfirm}
    />,
  );
  return onConfirm;
}

const cssOnly = (value: string) => (value.endsWith('.css') ? null : pathError);

function confirmInvalidPath() {
  const onConfirm = renderPrompt(vi.fn(), cssOnly);
  fireEvent.change(pathInput(), { target: { value: 'assets/theme' } });
  fireEvent.click(confirmButton());
  return onConfirm;
}

describe('PromptDialog', () => {
  it('passes the input value to onConfirm', () => {
    const onConfirm = renderPrompt();

    fireEvent.change(pathInput(), { target: { value: 'assets/theme.css' } });
    fireEvent.click(confirmButton());

    expect(onConfirm).toHaveBeenCalledWith('assets/theme.css');
  });

  it('blocks confirmation and describes the input with its validation error', () => {
    const onConfirm = confirmInvalidPath();

    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(pathError);
    expect(pathInput()).toHaveAccessibleDescription(pathError);
  });

  it('opens the validation error details from the input', () => {
    confirmInvalidPath();

    fireEvent.click(screen.getByRole('button', viewError));

    expect(screen.getByRole('dialog', { name: translate(uiMessages, 'en', 'feedbackDetails', { label, tone: errorTone }) }))
      .toHaveTextContent(pathError);
  });

  it('clears the validation error once the input is valid', () => {
    confirmInvalidPath();

    fireEvent.change(pathInput(), { target: { value: 'assets/theme.css' } });

    expect(pathInput()).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('button', viewError)).not.toBeInTheDocument();
  });
});
