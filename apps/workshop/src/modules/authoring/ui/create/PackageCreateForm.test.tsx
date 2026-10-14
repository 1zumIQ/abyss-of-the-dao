// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const navigation = vi.hoisted(() => ({ push: vi.fn() }));
const packageApi = vi.hoisted(() => ({ createWorkshopPackage: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => navigation }));
vi.mock('../api/create-package', () => packageApi);

import { PackageCreateForm } from './PackageCreateForm';
import { WorkshopAuthoringApiError } from '../api/request';

const uuidV7Pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

function fillCreateForm(displayName = '雪景增强', slug = 'snowpack') {
  fireEvent.change(screen.getByRole('textbox', { name: "Work name" }), {
    target: { value: displayName },
  });
  fireEvent.change(screen.getByRole('textbox', { name: "Package ID" }), {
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

afterEach(() => vi.unstubAllGlobals());

describe('PackageCreateForm', () => {
  it('opens the created Draft and restores the form after navigation starts', async () => {
    const draftId = '019b1022-8a8e-7a86-96e8-3d458ac39004';
    const created = deferred<{ draftId: string }>();
    packageApi.createWorkshopPackage.mockReturnValue(created.promise);
    render(<PackageCreateForm type="mod" />);

    fillCreateForm();
    fireEvent.click(screen.getByRole('button', { name: "Create MOD" }));
    expect(screen.getByRole('button', { name: "Creating…" })).toBeDisabled();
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
    expect(screen.getByRole('button', { name: "Create MOD" })).toBeEnabled();
  });

  it('reuses one request identity when an uncertain creation is retried', async () => {
    packageApi.createWorkshopPackage
      .mockRejectedValueOnce(new Error('response lost'))
      .mockResolvedValueOnce({ draftId: '019b1022-8a8e-7a86-96e8-3d458ac39005' });
    render(<PackageCreateForm type="mod" />);
    fillCreateForm();

    fireEvent.click(screen.getByRole('button', { name: "Create MOD" }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: "Create MOD" }));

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

    fireEvent.click(screen.getByRole('button', { name: "Create MOD" }));
    await screen.findByRole('alert');
    fireEvent.change(screen.getByRole('textbox', { name: "Package ID" }), {
      target: { value: 'snowpack_next' },
    });
    fireEvent.click(screen.getByRole('button', { name: "Create MOD" }));

    await waitFor(() => expect(packageApi.createWorkshopPackage).toHaveBeenCalledTimes(2));
    const firstRequestId = packageApi.createWorkshopPackage.mock.calls[0]?.[0].clientRequestId;
    const changedRequestId = packageApi.createWorkshopPackage.mock.calls[1]?.[0].clientRequestId;
    expect(changedRequestId).not.toBe(firstRequestId);
  });

  it.each([
    [503, 'SERVICE_UNAVAILABLE'],
    [409, 'PACKAGE_SLUG_CONFLICT'],
  ] as const)('shows safe diagnostics from a real %s creation response and preserves replay', async (status, code) => {
    const actual = await vi.importActual<typeof import('../api/create-package')>('../api/create-package');
    packageApi.createWorkshopPackage.mockImplementation(actual.createWorkshopPackage);
    const failureId = '01890d57-02d8-7cc1-98a1-123456789aff';
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({
      schemaVersion: 1,
      data: { code, message: 'private conflict detail' },
    }, { status, headers: { 'X-Workshop-Failure-Id': failureId } }));
    vi.stubGlobal('fetch', fetchMock);
    render(<PackageCreateForm type="mod" />);
    fillCreateForm();

    fireEvent.click(screen.getByRole('button', { name: "Create MOD" }));

    const feedbackButton = await screen.findByRole('button', { name: code === 'PACKAGE_SLUG_CONFLICT' ? "View Package ID error" : "View Work creation error" });
    if (code === 'PACKAGE_SLUG_CONFLICT') expect(screen.getByRole('textbox', { name: "Package ID" })).toHaveFocus();
    fireEvent.click(feedbackButton);
    const diagnostic = await screen.findByText(new RegExp(failureId, 'u'));
    expect(diagnostic).toHaveTextContent(code);
    expect(diagnostic).not.toHaveTextContent('private conflict detail');
    expect(screen.getByRole('textbox', { name: "Work name" })).toHaveValue('雪景增强');
    const slugInput = screen.getByRole('textbox', { name: "Package ID" });
    expect(slugInput).toHaveValue('snowpack');
    if (code === 'PACKAGE_SLUG_CONFLICT') {
      expect(slugInput).toHaveAccessibleDescription(/already in use/i);
    }
    expect(navigation.push).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: "Create MOD" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1]?.[1]?.body).toBe(fetchMock.mock.calls[0]?.[1]?.body);
    fireEvent.click(await screen.findByRole('button', { name: code === 'PACKAGE_SLUG_CONFLICT' ? "View Package ID error" : "View Work creation error" }));
    await screen.findByText(new RegExp(failureId, 'u'));

    fireEvent.change(slugInput, { target: { value: 'snowpack_next' } });
    if (code === 'PACKAGE_SLUG_CONFLICT') {
      expect(screen.queryByText(new RegExp(failureId, 'u'))).not.toBeInTheDocument();
    }
  });

  it('binds a slug conflict to the Workshop ID field until it changes', async () => {
    packageApi.createWorkshopPackage.mockRejectedValue(new WorkshopAuthoringApiError(
      409,
      'PACKAGE_SLUG_CONFLICT',
      'private conflict detail',
    ));
    render(<PackageCreateForm type="mod" />);
    fillCreateForm();

    fireEvent.click(screen.getByRole('button', { name: "Create MOD" }));

    const slugInput = screen.getByRole('textbox', { name: "Package ID" });
    const conflict = await screen.findByText("This package ID is already in use. Choose another and retry.");
    expect(slugInput).toHaveFocus();
    expect(slugInput).toHaveAttribute('aria-invalid', 'true');
    expect(slugInput).toHaveAttribute('aria-describedby', conflict.id);

    fireEvent.change(slugInput, { target: { value: 'snowpack_next' } });
    expect(screen.queryByText("This package ID is already in use. Choose another and retry."))
      .not.toBeInTheDocument();
    expect(slugInput).not.toHaveAttribute('aria-describedby');
  });
});
