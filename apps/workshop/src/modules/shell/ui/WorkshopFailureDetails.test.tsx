// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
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
    render(<WorkshopFailureDetails failureId={failureId} code="SOURCE_BINDING_INVALID" operation="submit_draft" stage="bridge-response" field="worldbook-bindings" providerStatus={503} reason="timeout" durationMs={60_001} budgetMs={60_000} />);
    fireEvent.click(screen.getByText('诊断信息'));
    fireEvent.click(screen.getByRole('button', { name: '复制诊断信息' }));
    await screen.findByText(/已复制/u);
    expect(copied).toContain(failureId);
    expect(copied).toContain('SOURCE_BINDING_INVALID');
    expect(copied).toContain('阶段：bridge-response');
    expect(copied).toContain('原因：timeout');
    expect(copied).toContain('字段：worldbook-bindings');
    expect(copied).toContain('宿主 HTTP 状态：503');
    expect(copied).toContain('耗时：60001 ms');
    expect(copied).toContain('超时预算：60000 ms');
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
    render(<WorkshopFailureDetails failureId="private-token" code="https://private.example/token" stage="Cookie: private" reason="https://private.example/token" field="private worldbook name" providerStatus={999} durationMs={NaN} budgetMs={-1} />);
    expect(screen.queryByText('诊断信息')).not.toBeInTheDocument();
  });

  it('preserves unsaved input while stale data pauses and resumes mutations', () => {
    const retry = vi.fn();
    const form = <><label>草稿名称<input defaultValue="原名称" /></label><button>保存草稿</button></>;
    const view = render(<WorkshopStaleData active={false} onRetry={retry}>{form}</WorkshopStaleData>);
    fireEvent.change(screen.getByRole('textbox', { name: '草稿名称' }), { target: { value: '尚未保存的名称' } });
    view.rerender(<WorkshopStaleData active onRetry={retry}>{form}</WorkshopStaleData>);
    expect(screen.getByRole('textbox', { name: '草稿名称' })).toHaveValue('尚未保存的名称');
    expect(screen.getByRole('button', { name: '保存草稿' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '重新读取最新状态' }));
    expect(retry).toHaveBeenCalledOnce();
    view.rerender(<WorkshopStaleData active={false} onRetry={retry}>{form}</WorkshopStaleData>);
    expect(screen.getByRole('textbox', { name: '草稿名称' })).toHaveValue('尚未保存的名称');
    expect(screen.getByRole('button', { name: '保存草稿' })).toBeEnabled();
  });

  it('keeps failure details usable while stale-data mutations are paused', async () => {
    const error = new WorkshopDataError('http', 'Unavailable', 503, 'SERVICE_UNAVAILABLE', null, failureId);
    render(<WorkshopStaleData error={error} onRetry={() => undefined}><button>提交修改</button></WorkshopStaleData>);
    expect(screen.getByRole('button', { name: '提交修改' })).toBeDisabled();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '查看过期数据警告' })); });
    fireEvent.click(screen.getByText('诊断信息'));
    expect(screen.getByRole('button', { name: '复制诊断信息' })).toBeEnabled();
    expect(screen.getByText(new RegExp(failureId))).toBeInTheDocument();
  });
});
