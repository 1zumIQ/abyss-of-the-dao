// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { WorkshopFailureDetails } from './WorkshopFailureDetails';
import { WorkshopStaleData } from './WorkshopStaleData';
import { WorkshopDataError } from '@/modules/client-data';

const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';

describe('Workshop failure details', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('copies the visible diagnostics and refreshes feedback for a changed report', async () => {
    let copied = '';
    vi.stubGlobal('navigator', { clipboard: { writeText: async (text: string) => { copied = text; } } });
    const view = render(<WorkshopFailureDetails failureId={failureId} code="SOURCE_BINDING_INVALID" operation="submit_draft" stage="bridge-response" field="worldbook-bindings" providerStatus={503} reason="timeout" durationMs={60_001} budgetMs={60_000} />);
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

    view.rerender(<WorkshopFailureDetails failureId={failureId} code="CARD_INVALID" />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(screen.getByText(new RegExp(failureId))).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Copy diagnostics' }));
    await screen.findByRole('button', { name: /copied.*copy diagnostics/iu });
    expect(copied).toContain('CARD_INVALID');
    expect(copied).not.toContain('SOURCE_BINDING_INVALID');
  });

  it('keeps the details readable when the clipboard is unavailable', async () => {
    vi.stubGlobal('navigator', {});
    render(<WorkshopFailureDetails failureId={failureId} code="CARD_INVALID" />);
    fireEvent.click(screen.getByText("Diagnostics"));
    fireEvent.click(screen.getByRole('button', { name: "Copy diagnostics" }));
    await screen.findByRole('button', { name: /copy failed/iu });
    expect(screen.getByRole('status')).toHaveTextContent('copy it manually');
    expect(screen.getByRole('status')).toBeVisible();
    expect(screen.getByText(new RegExp(failureId))).toBeInTheDocument();
  });

  it('does not display unvalidated private strings or a fabricated reference', () => {
    render(<WorkshopFailureDetails failureId="private-token" code="https://private.example/token" stage="Cookie: private" reason="https://private.example/token" field="private worldbook name" providerStatus={999} durationMs={NaN} budgetMs={-1} />);
    expect(screen.queryByText("Diagnostics")).not.toBeInTheDocument();
  });

  it('preserves unsaved input while stale data pauses and resumes mutations', () => {
    const retry = vi.fn();
    const form = <><label>Draft name<input defaultValue="原名称" /></label><button>Save draft</button></>;
    const view = render(<WorkshopStaleData error={undefined} onRetry={retry}>{form}</WorkshopStaleData>);
    fireEvent.change(screen.getByRole('textbox', { name: 'Draft name' }), { target: { value: '尚未保存的名称' } });
    view.rerender(<WorkshopStaleData error={new Error('refresh unavailable')} onRetry={retry}>{form}</WorkshopStaleData>);
    expect(screen.getByRole('textbox', { name: 'Draft name' })).toHaveValue('尚未保存的名称');
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: "Reload latest data" }));
    expect(retry).toHaveBeenCalledOnce();
    view.rerender(<WorkshopStaleData error={undefined} onRetry={retry}>{form}</WorkshopStaleData>);
    expect(screen.getByRole('textbox', { name: 'Draft name' })).toHaveValue('尚未保存的名称');
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled();
  });

  it('keeps failure details usable while stale-data mutations are paused', async () => {
    const error = new WorkshopDataError('http', 'Unavailable', 503, 'SERVICE_UNAVAILABLE', null, failureId);
    render(<WorkshopStaleData error={error} onRetry={() => undefined}><button>Submit changes</button></WorkshopStaleData>);
    expect(screen.getByRole('button', { name: 'Submit changes' })).toBeDisabled();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'View Outdated data warning' })); });
    fireEvent.click(screen.getByText("Diagnostics"));
    expect(screen.getByRole('button', { name: "Copy diagnostics" })).toBeEnabled();
    expect(screen.getByText(new RegExp(failureId))).toBeInTheDocument();
  });
});
