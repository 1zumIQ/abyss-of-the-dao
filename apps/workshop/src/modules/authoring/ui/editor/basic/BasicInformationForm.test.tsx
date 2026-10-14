/** @vitest-environment jsdom */

import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  WorkshopAuthoringAssetsReadModelV1,
  WorkshopAuthoringEditorBasicV1,
} from '@/modules/authoring/domain';

import { DraftEditorProvider } from '../../state';
import { BasicInformationForm } from './BasicInformationForm';

const api = vi.hoisted(() => ({
  getBasicSection: vi.fn(),
  saveBasicSection: vi.fn(),
}));

vi.mock('../../api/basic', () => ({
  getBasicSection: api.getBasicSection,
  saveBasicSection: api.saveBasicSection,
}));
vi.mock('../AuthoringIssues', () => ({ useAuthoringFieldIssues: () => [] }));
vi.mock('./PackageCoverControl', () => ({ PackageCoverControl: () => null }));

const draftId = '01890d57-02d8-7cc1-98a1-123456789a01';
const initial = {
  draftId,
  revision: 7,
  version: '1.0.0',
  displayName: 'Snow',
  summary: 'A package',
  tags: [],
  updatedAt: '2030-01-01T00:00:00.000Z',
} satisfies WorkshopAuthoringEditorBasicV1;
const initialAssets = {
  draftId,
  revision: 7,
  assets: [],
} satisfies WorkshopAuthoringAssetsReadModelV1;

describe('BasicInformationForm package tags', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    api.getBasicSection.mockReset();
    api.saveBasicSection.mockReset();
    api.saveBasicSection.mockResolvedValue({ revision: 8, changed: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps single-character editing focused on version and summary', async () => {
    render(
      <DraftEditorProvider draftId={draftId} revision={initial.revision}>
        <BasicInformationForm editable initial={initial} initialAssets={initialAssets} variant="single_character" />
      </DraftEditorProvider>,
    );
    await act(async () => undefined);
    expect(screen.queryByRole('textbox', { name: "Work name" })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: "Short description" }), { target: { value: '角色简介' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(api.saveBasicSection).toHaveBeenCalledWith(draftId, 7, {
      version: '1.0.0', displayName: 'Snow', summary: '角色简介', tags: [],
    });
  });

  it('associates invalid version feedback and keeps autosaving the entered draft', async () => {
    render(
      <DraftEditorProvider draftId={draftId} revision={initial.revision}>
        <BasicInformationForm editable initial={initial} initialAssets={initialAssets} />
      </DraftEditorProvider>,
    );
    await act(async () => undefined);
    const input = screen.getByRole('textbox', { name: "Version" });
    fireEvent.change(input, { target: { value: 'v1' } });
    fireEvent.blur(input);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription("Enter a three-part version number without a prefix.");
    fireEvent.click(screen.getByRole('button', { name: "View Version error" }));
    expect(screen.getByRole('dialog', { name: "Version error" })).toHaveTextContent('three-part version number');
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(api.saveBasicSection).toHaveBeenCalledWith(draftId, 7, {
      version: 'v1', displayName: 'Snow', summary: 'A package', tags: [],
    });
  });

  it('autosaves selected tags in catalog order with the current revision', async () => {
    render(
      <DraftEditorProvider draftId={draftId} revision={initial.revision}>
        <BasicInformationForm
          editable
          initial={initial}
          initialAssets={initialAssets}
        />
      </DraftEditorProvider>,
    );
    await act(async () => undefined);

    fireEvent.click(screen.getByRole('checkbox', { name: "Other" }));
    fireEvent.click(screen.getByRole('checkbox', { name: "Story" }));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(9_999);
    });
    expect(api.saveBasicSection).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(api.saveBasicSection).toHaveBeenCalledOnce();
    expect(api.saveBasicSection).toHaveBeenCalledWith(draftId, 7, {
      version: '1.0.0',
      displayName: 'Snow',
      summary: 'A package',
      tags: ['story', 'other'],
    });
  });
});
