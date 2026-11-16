// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FailureDetails } from './FailureDetails';
import { StaleData } from './StaleData';
import { WorkshopDataError } from '@daoyuan/workshop-client/data';

const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';

describe('Workshop failure details', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('copies the visible diagnostics and refreshes feedback for a changed report', async () => {
    let copied = '';
    vi.stubGlobal('navigator', { clipboard: { writeText: async (text: string) => { copied = text; } } });
    const view = render(<FailureDetails failureId={failureId} code="SOURCE_BINDING_INVALID" operation="submit_draft" stage="bridge-response" field="worldbook-bindings" providerStatus={503} reason="timeout" durationMs={60_001} budgetMs={60_000} />);
    fireEvent.click(screen.getByText("Diagnostics"));
    fireEvent.click(screen.getByRole('button', { name: "Copy diagnostics" }));
    expect(await screen.findByRole('button', { name: /copied.*copy diagnostics/iu })).toBeEnabled();
    expect(copied).toContain(failureId);
    expect(copied).toContain('SOURCE_BINDING_INVALID');
    expect(copied).toContain('Stage：bridge-response');
    expect(copied).toContain('Reason：timeout');
    expect(copied).toContain('Field：worldbook-bindings');
    expect(copied).toContain('Host HTTP status: 503');
    expect(copied).toContain('Duration：60001 ms');
    expect(copied).toContain('Timeout budget：60000 ms');
    expect(screen.getByText(new RegExp(failureId))).toHaveTextContent('SOURCE_BINDING_INVALID');

    view.rerender(<FailureDetails failureId={failureId} code="CARD_INVALID" />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(screen.getByText(new RegExp(failureId))).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Copy diagnostics' }));
    await screen.findByRole('button', { name: /copied.*copy diagnostics/iu });
    expect(copied).toContain('CARD_INVALID');
    expect(copied).not.toContain('SOURCE_BINDING_INVALID');
  });

  it('does not display unvalidated private strings or a fabricated reference', () => {
    render(<FailureDetails failureId="private-token" code="https://private.example/token" stage="Cookie: private" reason="https://private.example/token" field="private worldbook name" providerStatus={999} durationMs={NaN} budgetMs={-1} />);
    expect(screen.queryByText("Diagnostics")).not.toBeInTheDocument();
  });

  it('preserves unsaved input while stale data pauses and resumes mutations', () => {
    const retry = vi.fn();
    const form = <><label>Draft name<input defaultValue="原名称" /></label><button>Save draft</button></>;
    const view = render(<StaleData error={undefined} onRetry={retry}>{form}</StaleData>);
    fireEvent.change(screen.getByRole('textbox', { name: 'Draft name' }), { target: { value: '尚未保存的名称' } });
    view.rerender(<StaleData error={new Error('refresh unavailable')} onRetry={retry}>{form}</StaleData>);
    expect(screen.getByRole('textbox', { name: 'Draft name' })).toHaveValue('尚未保存的名称');
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalledOnce();
    view.rerender(<StaleData error={undefined} onRetry={retry}>{form}</StaleData>);
    expect(screen.getByRole('textbox', { name: 'Draft name' })).toHaveValue('尚未保存的名称');
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled();
  });

  it('says how old the paused content is and what the failed refresh pauses', () => {
    const error = new WorkshopDataError('http', 'Unavailable', 503, 'SERVICE_UNAVAILABLE', null, failureId);
    const content = <button>Unlist</button>;
    const description = 'Refreshing failed, so unlisting is paused until it works.';
    const view = render(<StaleData error={undefined} onRetry={() => undefined} subject="list">{content}</StaleData>);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    view.rerender(
      <StaleData description={description} error={error} onRetry={() => undefined} subject="list">{content}</StaleData>,
    );
    expect(screen.getByRole('button', { name: 'Unlist' })).toBeDisabled();
    expect(screen.getByRole('status'))
      .toHaveTextContent(/^Showing the list from \d{1,2}:\d{2}\s?[AP]M\. Refreshing failed, so unlisting is paused until it works\.Retry$/u);
    expect(screen.getByRole('status')).not.toHaveTextContent(failureId);
  });

  it('leaves out an age it does not know', () => {
    render(<StaleData error={new Error('refresh unavailable')} onRetry={() => undefined}><button>Unlist</button></StaleData>);
    expect(screen.getByRole('status'))
      .toHaveTextContent(/^Refreshing failed, so its actions are paused until it works\.Retry$/u);
  });
});
