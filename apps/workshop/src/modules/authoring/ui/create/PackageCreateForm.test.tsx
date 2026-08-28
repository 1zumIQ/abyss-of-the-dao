// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const navigation = vi.hoisted(() => ({ push: vi.fn() }));
const packageApi = vi.hoisted(() => ({ createWorkshopPackage: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => navigation }));
vi.mock('../api/create-package', () => packageApi);

import { PackageCreateForm } from './PackageCreateForm';

function deferred<Value>() {
  let resolve!: (value: Value | PromiseLike<Value>) => void;
  const promise = new Promise<Value>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

beforeEach(() => {
  navigation.push.mockReset();
  packageApi.createWorkshopPackage.mockReset();
});

describe('PackageCreateForm', () => {
  it('opens the created Draft and restores the form after navigation starts', async () => {
    const draftId = '019b1022-8a8e-7a86-96e8-3d458ac39004';
    const created = deferred<{ draftId: string }>();
    packageApi.createWorkshopPackage.mockReturnValue(created.promise);
    render(<PackageCreateForm type="mod" />);

    fireEvent.change(screen.getByRole('textbox', { name: '作品名称' }), {
      target: { value: '雪景增强' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: '作品ID' }), {
      target: { value: 'snowpack' },
    });
    fireEvent.click(screen.getByRole('button', { name: '创建 MOD' }));
    expect(screen.getByRole('button', { name: '正在创建…' })).toBeDisabled();

    created.resolve({ draftId });

    await waitFor(() => {
      expect(navigation.push).toHaveBeenCalledWith(`/workshop/drafts/${draftId}/basic`);
    });
    expect(screen.getByRole('button', { name: '创建 MOD' })).toBeEnabled();
  });
});
