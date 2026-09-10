// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { WorkshopFailureDetails } from './WorkshopFailureDetails';
import { WorkshopStaleData } from './WorkshopStaleData';
import { WorkshopDataError } from '@/modules/client-data';

const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';

describe('Workshop failure details', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('copies the reference and safe classification shown to the user', async () => {
    let copied = '';
    vi.stubGlobal('navigator', { clipboard: { writeText: async (text: string) => { copied = text; } } });
    render(<WorkshopFailureDetails failureId={failureId} code="SOURCE_BINDING_INVALID" operation="submit_draft" />);
    fireEvent.click(screen.getByText('诊断信息'));
    fireEvent.click(screen.getByRole('button', { name: '复制诊断信息' }));
    await screen.findByText(/已复制/u);
    expect(copied).toContain(failureId);
    expect(copied).toContain('SOURCE_BINDING_INVALID');
    expect(screen.getByText(new RegExp(failureId))).toHaveTextContent('SOURCE_BINDING_INVALID');
  });

  it('keeps the details readable when the clipboard is unavailable', async () => {
    vi.stubGlobal('navigator', {});
    render(<WorkshopFailureDetails failureId={failureId} code="CARD_INVALID" />);
    fireEvent.click(screen.getByText('诊断信息'));
    fireEvent.click(screen.getByRole('button', { name: '复制诊断信息' }));
    await screen.findByText(/手动复制/u);
    expect(screen.getByText(new RegExp(failureId))).toBeInTheDocument();
  });

  it('does not display unvalidated private strings or a fabricated reference', () => {
    render(<WorkshopFailureDetails failureId="private-token" code="https://private.example/token" stage="Cookie: private" />);
    expect(screen.queryByText('诊断信息')).not.toBeInTheDocument();
  });

  it('keeps failure details usable while stale-data mutations are paused', () => {
    const error = new WorkshopDataError('http', 'Unavailable', 503, 'SERVICE_UNAVAILABLE', null, failureId);
    render(<WorkshopStaleData error={error} onRetry={() => undefined}><button>提交修改</button></WorkshopStaleData>);
    expect(screen.getByRole('button', { name: '提交修改' })).toBeDisabled();
    fireEvent.click(screen.getByText('诊断信息'));
    expect(screen.getByRole('button', { name: '复制诊断信息' })).toBeEnabled();
    expect(screen.getByText(new RegExp(failureId))).toBeInTheDocument();
  });
});
