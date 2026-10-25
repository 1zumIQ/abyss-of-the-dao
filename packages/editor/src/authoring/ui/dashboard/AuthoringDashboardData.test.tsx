/** @vitest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createUnprovisionedAuthoringDashboard } from '@daoyuan/editor/authoring/domain';
import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import { AuthoringDashboardData } from './AuthoringDashboardData';

const state = vi.hoisted(() => ({ error: undefined as WorkshopDataError | undefined }));
vi.mock('swr', () => ({ default: (_key: unknown, _fetcher: unknown, options: { fallbackData: unknown }) => ({
  data: options.fallbackData, error: state.error, isLoading: false, mutate: async () => undefined,
}) }));
vi.mock('@daoyuan/workshop-client/shell/useWorkshopBrowserAuth', () => ({ useWorkshopBrowserAuth: () => ({ snapshot: { status: 'loading' } }) }));
vi.mock('./AuthoringDashboard', () => ({
  authoringDashboardRefreshInterval: () => 0,
  AuthoringDashboard: ({ actionsDisabled }: { actionsDisabled: boolean }) => <>
    <input aria-label="Search works" defaultValue="" />
    <button disabled={actionsDisabled}>{"Edit work"}</button>
  </>,
}));

describe('authoring dashboard revalidation', () => {
  it('preserves the page controls and pauses mutations until data is fresh again', () => {
    state.error = undefined;
    const initial = { kind: 'ready', sessionKey: 'session', dashboard: createUnprovisionedAuthoringDashboard() } as const;
    const view = render(<AuthoringDashboardData initial={initial} />);
    fireEvent.change(screen.getByRole('textbox', { name: "Search works" }), { target: { value: '雪景' } });
    state.error = new WorkshopDataError('http', 'Unavailable', 503);
    view.rerender(<AuthoringDashboardData initial={initial} />);
    expect(screen.getByRole('textbox', { name: "Search works" })).toHaveValue('雪景');
    expect(screen.getByRole('button', { name: "Edit work" })).toBeDisabled();
    state.error = undefined;
    view.rerender(<AuthoringDashboardData initial={initial} />);
    expect(screen.getByRole('textbox', { name: "Search works" })).toHaveValue('雪景');
    expect(screen.getByRole('button', { name: "Edit work" })).toBeEnabled();
  });
});
