/** @vitest-environment jsdom */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminNotificationCodec, createNotificationCommandCodec, editNotificationCommandCodec, notificationErrorCodec } from '@daoyuan/notifications/contracts';
import { NotificationForm } from './notification-form';

const id = '8ca6f7fc-fae0-4469-baf8-59b8fe076d60';
const pollId = '3f06d237-98dc-4f5e-ae7d-df3266e4060a';
const first = 'c535f15a-3f42-4f9d-a917-44bbda1789c2';
const second = 'c33a92bd-1957-410b-aa6e-a11d6ea70320';
const notice = { id, title: 'Favorite theme', body: 'Vote below', polls: [{ id: pollId, question: 'Theme?', type: 'single' as const, options: [{ id: first, label: 'Night' }, { id: second, label: 'Day' }] }], closesAt: new Date('2020-01-01T00:00:01.123Z').getTime(), audience: 'global' as const, publishedAt: 1, contentRevision: 2 };
afterEach(() => vi.unstubAllGlobals());

describe('notification authoring', () => {
  it('allows correcting a definitively rejected publication before creating a new intent', async () => {
    const requests: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_path: string, options?: RequestInit) => {
      const command = JSON.parse(options?.body as string) as unknown;
      requests.push(command);
      if (requests.length === 1) return Response.json(notificationErrorCodec.encode({ code: 'DEADLINE_CHANGE_NOT_ALLOWED' }), { status: 400 });
      const parsed = createNotificationCommandCodec.decode(command).data;
      return Response.json(adminNotificationCodec.encode({ ...parsed, id: parsed.notificationId, audience: 'global', publishedAt: 1, contentRevision: 1 }));
    }));
    const onSaved = vi.fn();
    render(<NotificationForm onSaved={onSaved} onCancel={() => undefined} />);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Rejected update' } });
    fireEvent.click(screen.getByRole('button', { name: 'Publish notification' }));
    await screen.findByRole('alert');
    expect(screen.getByLabelText('Title')).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Corrected update' } });
    fireEvent.click(screen.getByRole('button', { name: 'Publish notification' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(requests).toHaveLength(2);
    const original = createNotificationCommandCodec.decode(requests[0]).data;
    const corrected = createNotificationCommandCodec.decode(requests[1]).data;
    expect(original.title).toBe('Rejected update');
    expect(corrected.title).toBe('Corrected update');
    expect(corrected.notificationId).not.toBe(original.notificationId);
  });
  it('retries an uncertain publication with the same ID, content and recipient', async () => {
    const requests: unknown[] = [];
    const fetch = vi.fn(async (_path: string, options?: RequestInit) => {
      const command = JSON.parse(options?.body as string) as unknown;
      requests.push(command);
      if (requests.length === 1) throw new Error('Disconnected');
      const parsed = createNotificationCommandCodec.decode(command).data;
      return Response.json(adminNotificationCodec.encode({ id: parsed.notificationId, ...parsed, audience: 'personal', publishedAt: 1, contentRevision: 1 }));
    });
    vi.stubGlobal('fetch', fetch);
    const onSaved = vi.fn();
    render(<NotificationForm onSaved={onSaved} onCancel={() => undefined} />);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Hello' } });
    fireEvent.change(screen.getByLabelText('Body (Markdown)'), { target: { value: 'Keep this message for the recipient.' } });
    fireEvent.change(screen.getByLabelText('Audience'), { target: { value: 'personal' } });
    fireEvent.change(screen.getByLabelText(/Discord user ID/), { target: { value: '123456789012345678' } });
    fireEvent.click(screen.getByRole('button', { name: 'Publish notification' }));
    await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getByLabelText('Title')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(requests).toHaveLength(2);
    expect(createNotificationCommandCodec.decode(requests[0]).data).toMatchObject({
      title: 'Hello',
      body: 'Keep this message for the recipient.',
      audience: { type: 'personal', recipientDiscordId: '123456789012345678' },
    });
    expect(requests[1]).toEqual(requests[0]);
    expect(fetch.mock.calls.every(([path]) => !path.includes('123456789012345678'))).toBe(true);
  });
  it('confirms an uncertain personal publication through the retry action', async () => {
    const requests: Array<{ path: string; command: unknown }> = [];
    vi.stubGlobal('fetch', vi.fn(async (path: string, options?: RequestInit) => {
      const command = JSON.parse(options?.body as string) as unknown;
      requests.push({ path, command });
      if (requests.length === 1) return Response.json(notificationErrorCodec.encode({ code: 'DISCOVERY_UPDATE_FAILED' }), { status: 503 });
      const value = createNotificationCommandCodec.decode(command).data;
      return Response.json(adminNotificationCodec.encode({ ...value, id: value.notificationId, audience: 'personal', publishedAt: 1, contentRevision: 1 }));
    }));
    const onSaved = vi.fn();
    render(<NotificationForm onSaved={onSaved} onCancel={() => undefined} />);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Personal update' } });
    fireEvent.change(screen.getByLabelText('Audience'), { target: { value: 'personal' } });
    fireEvent.change(screen.getByLabelText(/Discord user ID/), { target: { value: '123456789012345678' } });
    fireEvent.click(screen.getByRole('button', { name: 'Publish notification' }));
    await screen.findByRole('alert');
    expect(screen.queryByRole('button', { name: 'Refresh notification' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(requests).toHaveLength(2);
    expect(requests[1]).toEqual(requests[0]);
    expect(screen.getByLabelText(/Discord user ID/)).toHaveValue('');
  });
  it('repairs a partially committed edit using its exact command before replacing the form', async () => {
    const requests: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_path: string, options?: RequestInit) => {
      const command = JSON.parse(options?.body as string) as unknown;
      requests.push(command);
      if (requests.length === 1) return Response.json(notificationErrorCodec.encode({ code: 'DISCOVERY_UPDATE_FAILED' }), { status: 503 });
      const value = editNotificationCommandCodec.decode(command).data;
      return Response.json(adminNotificationCodec.encode({ ...notice, ...value, contentRevision: 3 }));
    }));
    render(<NotificationForm notification={notice} onSaved={() => undefined} onCancel={() => undefined} />);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Corrected title' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getByLabelText('Title')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Refresh notification' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByLabelText('Title')).toBeEnabled());
    expect(requests).toHaveLength(2);
    expect(requests[1]).toEqual(requests[0]);
    expect(screen.getByLabelText('Title')).toHaveValue('Corrected title');
  });
  it('preserves published IDs, structure and an unchanged past cutoff when correcting wording', async () => {
    let submitted: unknown;
    vi.stubGlobal('fetch', vi.fn(async (_path: string, options?: RequestInit) => {
      submitted = JSON.parse(options?.body as string) as unknown;
      return Response.json(adminNotificationCodec.encode(notice));
    }));
    render(<NotificationForm notification={notice} onSaved={() => undefined} onCancel={() => undefined} />);
    expect(screen.queryByRole('button', { name: 'Add poll' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add option' })).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^Deadline/)).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Option 1'), { target: { value: 'Nighttime' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(submitted).toBeDefined());
    const value = editNotificationCommandCodec.decode(submitted).data;
    expect(value.closesAt).toBe(notice.closesAt);
    expect(value.polls[0]?.id).toBe(pollId);
    expect(value.polls[0]?.options).toEqual([{ id: first, label: 'Nighttime' }, { id: second, label: 'Day' }]);
    expect(value.expectedContentRevision).toBe(2);
  });
  it('preserves the form on a stale edit and requires explicitly loading current content', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(notificationErrorCodec.encode({ code: 'CONTENT_REVISION_CONFLICT' }), { status: 409 })));
    render(<NotificationForm notification={notice} onSaved={() => undefined} onCancel={() => undefined} />);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'My correction' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByRole('alert');
    expect(screen.getByLabelText('Title')).toHaveValue('My correction');
    expect(screen.getByRole('button', { name: 'Refresh notification' })).toBeVisible();
  });
  it('renders Markdown previews without raw HTML or executable URLs', () => {
    render(<NotificationForm onSaved={() => undefined} onCancel={() => undefined} />);
    fireEvent.change(screen.getByLabelText('Body (Markdown)'), { target: { value: '**Useful** <button>Unsafe button</button> [click](javascript:alert(1))' } });
    expect(screen.getByText('Useful')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Unsafe button' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'click' })).not.toBeInTheDocument();
  });
});
