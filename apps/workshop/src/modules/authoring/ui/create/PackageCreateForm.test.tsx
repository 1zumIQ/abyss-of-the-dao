// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const navigation = vi.hoisted(() => ({ push: vi.fn() }));
const packageApi = vi.hoisted(() => ({ createWorkshopPackage: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => navigation }));
vi.mock('../api/create-package', () => packageApi);

import { PackageCreateForm } from './PackageCreateForm';
import { WorkshopAuthoringApiError } from '../api/request';

const uuidV7Pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

function fillCreateForm(displayName = '雪景增强', slug = 'snowpack') {
  fireEvent.change(screen.getByRole('textbox', { name: '作品名称' }), {
    target: { value: displayName },
  });
  fireEvent.change(screen.getByRole('textbox', { name: '作品ID' }), {
    target: { value: slug },
  });
}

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

    fillCreateForm();
    fireEvent.click(screen.getByRole('button', { name: '创建 MOD' }));
    expect(screen.getByRole('button', { name: '正在创建…' })).toBeDisabled();
    expect(packageApi.createWorkshopPackage).toHaveBeenCalledWith({
      type: 'mod',
      clientRequestId: expect.stringMatching(uuidV7Pattern),
      displayName: '雪景增强',
      slug: 'snowpack',
    });

    created.resolve({ draftId });

    await waitFor(() => {
      expect(navigation.push).toHaveBeenCalledWith(`/workshop/drafts/${draftId}/basic`);
    });
    expect(screen.getByRole('button', { name: '创建 MOD' })).toBeEnabled();
  });

  it('reuses one request identity when an uncertain creation is retried', async () => {
    packageApi.createWorkshopPackage
      .mockRejectedValueOnce(new Error('response lost'))
      .mockResolvedValueOnce({ draftId: '019b1022-8a8e-7a86-96e8-3d458ac39005' });
    render(<PackageCreateForm type="mod" />);
    fillCreateForm();

    fireEvent.click(screen.getByRole('button', { name: '创建 MOD' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: '创建 MOD' }));

    await waitFor(() => expect(packageApi.createWorkshopPackage).toHaveBeenCalledTimes(2));
    const firstRequestId = packageApi.createWorkshopPackage.mock.calls[0]?.[0].clientRequestId;
    const retryRequestId = packageApi.createWorkshopPackage.mock.calls[1]?.[0].clientRequestId;
    expect(retryRequestId).toBe(firstRequestId);
  });

  it('starts a new request identity after the creation input changes', async () => {
    packageApi.createWorkshopPackage
      .mockRejectedValueOnce(new Error('response lost'))
      .mockResolvedValueOnce({ draftId: '019b1022-8a8e-7a86-96e8-3d458ac39006' });
    render(<PackageCreateForm type="mod" />);
    fillCreateForm();

    fireEvent.click(screen.getByRole('button', { name: '创建 MOD' }));
    await screen.findByRole('alert');
    fireEvent.change(screen.getByRole('textbox', { name: '作品ID' }), {
      target: { value: 'snowpack_next' },
    });
    fireEvent.click(screen.getByRole('button', { name: '创建 MOD' }));

    await waitFor(() => expect(packageApi.createWorkshopPackage).toHaveBeenCalledTimes(2));
    const firstRequestId = packageApi.createWorkshopPackage.mock.calls[0]?.[0].clientRequestId;
    const changedRequestId = packageApi.createWorkshopPackage.mock.calls[1]?.[0].clientRequestId;
    expect(changedRequestId).not.toBe(firstRequestId);
  });

  it('binds a slug conflict to the Workshop ID field until it changes', async () => {
    packageApi.createWorkshopPackage.mockRejectedValue(new WorkshopAuthoringApiError(
      409,
      'PACKAGE_SLUG_CONFLICT',
      'private conflict detail',
    ));
    render(<PackageCreateForm type="mod" />);
    fillCreateForm();

    fireEvent.click(screen.getByRole('button', { name: '创建 MOD' }));

    const slugInput = screen.getByRole('textbox', { name: '作品ID' });
    const conflict = await screen.findByText('这个作品 ID 已被占用，请换一个后重试。');
    expect(slugInput).toHaveFocus();
    expect(slugInput).toHaveAttribute('aria-invalid', 'true');
    expect(slugInput).toHaveAttribute('aria-describedby', conflict.id);

    fireEvent.change(slugInput, { target: { value: 'snowpack_next' } });
    expect(screen.queryByText('这个作品 ID 已被占用，请换一个后重试。'))
      .not.toBeInTheDocument();
    expect(slugInput).not.toHaveAttribute('aria-describedby');
  });
});
