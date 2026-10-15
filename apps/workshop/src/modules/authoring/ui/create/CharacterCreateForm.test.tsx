/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const navigation = vi.hoisted(() => ({ push: vi.fn() }));
const api = vi.hoisted(() => ({ createWorkshopCharacter: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => navigation }));
vi.mock('../api/create-character', () => api);

import { CharacterCreateForm } from './CharacterCreateForm';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('quick character creation', () => {
  it('opens associated validation details from the input without submitting', async () => {
    render(<CharacterCreateForm />);
    const input = screen.getByRole('textbox', { name: "Character name" });
    fireEvent.change(input, { target: { value: '小_雪' } });
    fireEvent.blur(input);
    expect(input).toHaveAccessibleDescription(/without colons or underscores/ui);
    fireEvent.click(screen.getByRole('button', { name: "View Character name error" }));
    expect(await screen.findByRole('dialog', { name: "Character name error" })).toHaveTextContent('without colons or underscores');
    expect(api.createWorkshopCharacter).not.toHaveBeenCalled();
  });
  it('only requires a character name and opens its draft', async () => {
    api.createWorkshopCharacter.mockResolvedValue({ draftId: '01890d57-02d8-7cc1-98a1-123456789a01' });
    render(<CharacterCreateForm />);
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
    fireEvent.change(screen.getByRole('textbox', { name: "Character name" }), { target: { value: '小雪' } });
    fireEvent.click(screen.getByRole('button', { name: "View help for Character work title" }));
    expect(screen.getByText("Work title: MOD: 小雪")).toBeVisible();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: "Start creating" }));
    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith('/workshop/drafts/01890d57-02d8-7cc1-98a1-123456789a01/basic'));
    expect(api.createWorkshopCharacter).toHaveBeenCalledWith({ characterName: '小雪', clientRequestId: expect.any(String) });
  });

  it('keeps the same creation intent after a lost response', async () => {
    api.createWorkshopCharacter.mockRejectedValue(new Error('response lost'));
    render(<CharacterCreateForm />);
    fireEvent.change(screen.getByRole('textbox', { name: "Character name" }), { target: { value: '小雪' } });
    fireEvent.click(screen.getByRole('button', { name: "Start creating" }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: "Start creating" }));
    await waitFor(() => expect(api.createWorkshopCharacter).toHaveBeenCalledTimes(2));
    expect(api.createWorkshopCharacter.mock.calls[1]?.[0]).toEqual(api.createWorkshopCharacter.mock.calls[0]?.[0]);
  });

  it.each(['', '角色：小雪', '小_雪'])('rejects invalid name %s before creation', (name) => {
    render(<CharacterCreateForm />);
    fireEvent.change(screen.getByRole('textbox', { name: "Character name" }), { target: { value: name } });
    fireEvent.click(screen.getByRole('button', { name: "Start creating" }));
    expect(screen.getByRole('textbox', { name: "Character name" })).toHaveAttribute('aria-invalid', 'true');
    expect(api.createWorkshopCharacter).not.toHaveBeenCalled();
  });
});
