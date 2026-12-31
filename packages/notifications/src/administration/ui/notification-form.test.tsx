/** @vitest-environment jsdom */
import { useState, type ComponentProps } from 'react';
import userEvent from '@testing-library/user-event';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';
import {
  adminNotificationCodec,
  editNotificationCommandCodec,
  notificationErrorCodec,
  notificationRecipientDirectoryCodec,
  notificationRecipientSearchCodec,
  notificationSendResultCodec,
  sendNotificationCommandCodec,
  type SendNotificationCommand,
} from '@daoyuan/notifications/contracts';
import { FAILURE_ID_HEADER } from '@daoyuan/monitoring/failure-reference';
import { AdministrationTestHost } from '../../../testing/administration-host';
import { NotificationForm as HostlessNotificationForm } from './notification-form';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);

type FormProps = ComponentProps<typeof HostlessNotificationForm>;
function NotificationForm({ onAccessFailure = () => undefined, ...props }: Omit<FormProps, 'onAccessFailure'> & Partial<Pick<FormProps, 'onAccessFailure'>>) {
  return <AdministrationTestHost runner={test.runner}><HostlessNotificationForm {...props} onAccessFailure={onAccessFailure} /></AdministrationTestHost>;
}

const id = '8ca6f7fc-fae0-4469-baf8-59b8fe076d60';
const pollId = '3f06d237-98dc-4f5e-ae7d-df3266e4060a';
const first = 'c535f15a-3f42-4f9d-a917-44bbda1789c2';
const second = 'c33a92bd-1957-410b-aa6e-a11d6ea70320';
const notice = { id, title: 'Favorite theme', body: 'Vote below', polls: [{ id: pollId, question: 'Theme?', type: 'single' as const, options: [{ id: first, label: 'Night' }, { id: second, label: 'Day' }] }], closesAt: new Date('2020-01-01T00:00:01.123Z').getTime(), audience: 'global' as const, publishedAt: 1, contentRevision: 2 };
afterEach(() => vi.unstubAllGlobals());

/** The search delays run on this virtual clock. */
let test: TestRunner;
beforeEach(() => { test = makeTestRunner(); });
// Unmount first: work the tree starts on its way out still needs the runtime.
afterEach(async () => {
  cleanup();
  await test.dispose();
});


const QINGFENG = { discordId: '123456789012345678', publisherId: 'pub_v1_qingfeng', displayName: '清风', username: 'qingfeng' };

/** The people directory the form reads, then the given handler for everything else. */
function withDirectory(handler: (path: string, options?: RequestInit) => Promise<Response> | Response) {
  return vi.fn(async (path: string, options?: RequestInit) => {
    if (path.includes('/people')) {
      const search = new URL(path, 'https://admin.test').searchParams.get('q') ?? '';
      if (search) return Response.json(notificationRecipientSearchCodec.encode({
        people: '清风qingfeng'.includes(search.replace(/^@/u, '')) ? [QINGFENG] : [],
      }));
      return Response.json(notificationRecipientDirectoryCodec.encode({
        roles: { moderator: 3, admin: 1 },
        sender: { key: 'administrator:pub_v1_baize', kind: 'administrator', name: '白泽', username: 'baize' },
      }));
    }
    return handler(path, options);
  });
}

/** The send result the Worker answers with for a command. */
function sent(command: unknown): Response {
  const { batchId, audience, ...content } = sendNotificationCommandCodec.decode(command).data as SendNotificationCommand;
  return Response.json(notificationSendResultCodec.encode({
    batchId, count: 1,
    first: { ...content, id: batchId, audience: audience.type === 'global' ? 'global' : 'personal', publishedAt: 1, contentRevision: 1 },
  }));
}

/** Picks one person through the recipient search. */
async function pickRecipient() {
  fireEvent.click(screen.getByRole('radio', { name: /Specific people/u }));
  fireEvent.change(screen.getByRole('combobox', { name: t('addRecipient') }), { target: { value: '清' } });
  // The directory is searched once typing pauses.
  await act(() => test.advance('250 millis'));
  fireEvent.mouseDown(await screen.findByRole('option', { name: /清风/u }));
}

function PermissionAwareForm({ editing = false }: Readonly<{ editing?: boolean }>) {
  const [accessFailure, setAccessFailure] = useState<'loginRequired' | 'denied' | null>(null);
  return accessFailure
    ? <p role="alert">{accessFailure === 'loginRequired' ? 'Sign in to continue' : 'Access denied'}</p>
    : <NotificationForm notification={editing ? notice : undefined} onSaved={() => undefined} onCancel={() => undefined} onAccessFailure={setAccessFailure} />;
}


describe('notification authoring', () => {
  it('allows correcting a definitively rejected publication before creating a new intent', async () => {
    const requests: unknown[] = [];
    vi.stubGlobal('fetch', withDirectory(async (_path: string, options?: RequestInit) => {
      const command = JSON.parse(options?.body as string) as unknown;
      requests.push(command);
      if (requests.length === 1) return Response.json(notificationErrorCodec.encode({ code: 'DEADLINE_CHANGE_NOT_ALLOWED' }), { status: 400 });
      return sent(command);
    }));
    const onSaved = vi.fn();
    render(<NotificationForm onSaved={onSaved} onCancel={() => undefined} />);
    expect(screen.getByRole('textbox', { name: /^Title$/ })).toHaveFocus();
    fireEvent.change(screen.getByLabelText(t('notificationTitle')), { target: { value: 'Rejected update' } });
    fireEvent.click(screen.getByRole('button', { name: t('publishAnnouncement') }));
    await screen.findByRole('alert');
    expect(screen.getByLabelText(t('notificationTitle'))).toBeEnabled();
    expect(screen.queryByRole('button', { name: t('retry') })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(t('notificationTitle')), { target: { value: 'Corrected update' } });
    fireEvent.click(screen.getByRole('button', { name: t('publishAnnouncement') }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(requests).toHaveLength(2);
    const original = sendNotificationCommandCodec.decode(requests[0]).data;
    const corrected = sendNotificationCommandCodec.decode(requests[1]).data;
    expect(original.title).toBe('Rejected update');
    expect(corrected.title).toBe('Corrected update');
    expect(corrected.batchId).not.toBe(original.batchId);
  });
  it('retries an uncertain send with the same batch ID, content and recipients', async () => {
    const user = userEvent.setup();
    const requests: unknown[] = [];
    const fetch = withDirectory(async (_path: string, options?: RequestInit) => {
      const command = JSON.parse(options?.body as string) as unknown;
      requests.push(command);
      if (requests.length === 1) throw new Error('Disconnected');
      return sent(command);
    });
    vi.stubGlobal('fetch', fetch);
    const onSaved = vi.fn();
    render(<NotificationForm onSaved={onSaved} onCancel={() => undefined} />);
    fireEvent.change(screen.getByLabelText(t('notificationTitle')), { target: { value: 'Hello' } });
    await user.click(screen.getByRole('textbox', { name: t('body') }));
    await user.paste('Keep this message for the recipient.');
    await pickRecipient();
    fireEvent.click(screen.getByRole('button', { name: t('sendToPerson') }));
    await screen.findByRole('button', { name: t('retry') });
    expect(screen.getByLabelText(t('notificationTitle'))).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: t('retry') }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(requests).toHaveLength(2);
    expect(sendNotificationCommandCodec.decode(requests[0]).data).toMatchObject({
      title: 'Hello',
      body: 'Keep this message for the recipient.',
      audience: { type: 'people', recipientDiscordIds: ['123456789012345678'] },
    });
    expect(requests[1]).toEqual(requests[0]);
    expect(fetch.mock.calls.every(([path]) => !path.includes('123456789012345678'))).toBe(true);
  });
  it('confirms an uncertain personal send through the retry action', async () => {
    const requests: Array<{ path: string; command: unknown }> = [];
    vi.stubGlobal('fetch', withDirectory(async (path: string, options?: RequestInit) => {
      const command = JSON.parse(options?.body as string) as unknown;
      requests.push({ path, command });
      if (requests.length === 1) return Response.json(notificationErrorCodec.encode({ code: 'UNAVAILABLE' }), { status: 503 });
      return sent(command);
    }));
    const onSaved = vi.fn();
    render(<NotificationForm onSaved={onSaved} onCancel={() => undefined} />);
    fireEvent.change(screen.getByLabelText(t('notificationTitle')), { target: { value: 'Personal update' } });
    await pickRecipient();
    fireEvent.click(screen.getByRole('button', { name: t('sendToPerson') }));
    await screen.findByRole('alert');
    expect(screen.queryByRole('button', { name: t('loadCurrent') })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: t('retry') }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(requests).toHaveLength(2);
    expect(requests[1]).toEqual(requests[0]);
    expect(requests[0]?.path).toMatch(/\/sends$/u);
    expect(screen.queryByRole('button', { name: /^Remove/u })).not.toBeInTheDocument();
  });

  it('sends to a role by name, or to pasted Discord IDs, and names who it sends as', async () => {
    const requests: unknown[] = [];
    vi.stubGlobal('fetch', withDirectory(async (_path: string, options?: RequestInit) => {
      const command = JSON.parse(options?.body as string) as unknown;
      requests.push(command);
      return sent(command);
    }));
    const onSaved = vi.fn();
    render(<NotificationForm initialAudience="people" onSaved={onSaved} onCancel={() => undefined} />);
    fireEvent.change(screen.getByLabelText(t('notificationTitle')), { target: { value: 'Rota' } });
    expect(await screen.findByText((_, element) => element?.tagName === 'P'
      && /^Sends as 白泽 \(Administrator\)\./u.test(element.textContent ?? ''))).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: t('sendToPeople', { count: '0' }) }));
    expect(await screen.findByRole('alert')).toHaveTextContent(t('noRecipients'));
    fireEvent.paste(screen.getByRole('combobox', { name: t('addRecipient') }), { clipboardData: { getData: () => '100000000000000001\n100000000000000002' } });
    expect(screen.getByRole('button', { name: t('removeRecipient', { name: '100000000000000001' }) })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: t('sendToPeople', { count: '2' }) }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(sendNotificationCommandCodec.decode(requests[0]).data.audience)
      .toEqual({ type: 'people', recipientDiscordIds: ['100000000000000001', '100000000000000002'] });

    onSaved.mockClear();
    render(<NotificationForm onSaved={onSaved} onCancel={() => undefined} />);
    const forms = screen.getAllByRole('radio', { name: (name) => name.startsWith(t('audience.role')) });
    fireEvent.click(forms.at(-1)!);
    fireEvent.click(await screen.findByRole('button', { name: 'Administrators · 1' }));
    fireEvent.change(screen.getAllByLabelText(t('notificationTitle')).at(-1)!, { target: { value: 'For admins' } });
    fireEvent.click(screen.getByRole('button', { name: t('sendToRoleOne.admin') }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(sendNotificationCommandCodec.decode(requests[1]).data.audience).toEqual({ type: 'role', role: 'admin' });
  });
  it('retries an unconfirmed edit using its exact command before replacing the form', async () => {
    const requests: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_path: string, options?: RequestInit) => {
      const command = JSON.parse(options?.body as string) as unknown;
      requests.push(command);
      if (requests.length === 1) return Response.json(notificationErrorCodec.encode({ code: 'UNAVAILABLE' }), { status: 503 });
      const value = editNotificationCommandCodec.decode(command).data;
      return Response.json(adminNotificationCodec.encode({ ...notice, ...value, contentRevision: 3 }));
    }));
    render(<NotificationForm notification={notice} onSaved={() => undefined} onCancel={() => undefined} />);
    fireEvent.change(screen.getByLabelText(t('notificationTitle')), { target: { value: 'Corrected title' } });
    fireEvent.click(screen.getByRole('button', { name: t('save') }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn’t confirm saving/i);
    expect(screen.getByLabelText(t('notificationTitle'))).toBeDisabled();
    expect(screen.queryByRole('button', { name: t('loadCurrent') })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: t('retry') }));
    await waitFor(() => expect(screen.getByLabelText(t('notificationTitle'))).toBeEnabled());
    expect(requests).toHaveLength(2);
    expect(requests[1]).toEqual(requests[0]);
    expect(screen.getByLabelText(t('notificationTitle'))).toHaveValue('Corrected title');
  });
  it('states an unconfirmed publication and keeps its server failure ID copyable', async () => {
    const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
    vi.stubGlobal('fetch', withDirectory(async () => Response.json(
      notificationErrorCodec.encode({ code: 'UNAVAILABLE' }),
      { status: 503, headers: { [FAILURE_ID_HEADER]: failureId } },
    )));
    render(<NotificationForm onSaved={() => undefined} onCancel={() => undefined} />);
    fireEvent.change(screen.getByLabelText(t('notificationTitle')), { target: { value: 'Hello' } });
    fireEvent.click(screen.getByRole('button', { name: t('publishAnnouncement') }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(t('publishUnconfirmed'));
    fireEvent.click(within(alert).getByText('Diagnostics'));
    const report = within(alert).getByText(new RegExp(`Diagnostic ID: ${failureId}`, 'u'));
    expect(report.textContent?.split('\n')).toEqual(expect.arrayContaining([
      'Operation: notifications_send',
      'Outcome: unknown',
      'HTTP status: 503',
    ]));
    expect(screen.getByRole('button', { name: t('retry') })).toBeEnabled();
  });
  it('preserves published IDs, structure and an unchanged past cutoff when correcting wording', async () => {
    let submitted: unknown;
    vi.stubGlobal('fetch', vi.fn(async (_path: string, options?: RequestInit) => {
      submitted = JSON.parse(options?.body as string) as unknown;
      return Response.json(adminNotificationCodec.encode(notice));
    }));
    render(<NotificationForm notification={notice} onSaved={() => undefined} onCancel={() => undefined} />);
    expect(screen.queryByRole('button', { name: t('addPoll') })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t('addOption') })).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^Deadline/)).toBeDisabled();
    fireEvent.change(screen.getByLabelText(t('option', { number: '1' })), { target: { value: 'Nighttime' } });
    fireEvent.click(screen.getByRole('button', { name: t('save') }));
    await waitFor(() => expect(submitted).toBeDefined());
    const value = editNotificationCommandCodec.decode(submitted).data;
    expect(value.closesAt).toBe(notice.closesAt);
    expect(value.polls[0]?.id).toBe(pollId);
    expect(value.polls[0]?.options).toEqual([{ id: first, label: 'Nighttime' }, { id: second, label: 'Day' }]);
    expect(value.expectedContentRevision).toBe(2);
  });
  it('preserves the form on a stale edit and requires explicitly loading current content', async () => {
    const latest = { ...notice, title: 'Current server title', contentRevision: 3 };
    const commands: unknown[] = [];
    const fetch = vi.fn(async (_path: string, options?: RequestInit) => {
      if (options?.method !== 'PUT') return Response.json(adminNotificationCodec.encode(latest));
      commands.push(JSON.parse(options.body as string) as unknown);
      return commands.length === 1
        ? Response.json(notificationErrorCodec.encode({ code: 'CONTENT_REVISION_CONFLICT' }), { status: 409 })
        : Response.json(adminNotificationCodec.encode(latest));
    });
    vi.stubGlobal('fetch', fetch);
    render(<NotificationForm notification={notice} onSaved={() => undefined} onCancel={() => undefined} />);
    fireEvent.change(screen.getByLabelText(t('notificationTitle')), { target: { value: 'My correction' } });
    fireEvent.click(screen.getByRole('button', { name: t('save') }));
    await screen.findByRole('alert');
    expect(screen.getByLabelText(t('notificationTitle'))).toHaveValue('My correction');
    expect(fetch).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole('button', { name: t('loadCurrent') }));
    await waitFor(() => expect(screen.getByLabelText(t('notificationTitle'))).toHaveValue(latest.title));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(t('notificationTitle')), { target: { value: 'Rebased correction' } });
    fireEvent.click(screen.getByRole('button', { name: t('save') }));
    await waitFor(() => expect(commands).toHaveLength(2));
    expect(editNotificationCommandCodec.decode(commands[1]).data).toMatchObject({
      title: 'Rebased correction',
      expectedContentRevision: latest.contentRevision,
    });
  });
  it('publishes poll settings and image lines through the authoring controls', async () => {
    const user = userEvent.setup();
    let submitted: unknown;
    vi.stubGlobal('fetch', withDirectory(async (_path: string, options?: RequestInit) => {
      submitted = JSON.parse(options?.body as string) as unknown;
      return sent(submitted);
    }));
    const onSaved = vi.fn();
    render(<NotificationForm onSaved={onSaved} onCancel={() => undefined} />);
    fireEvent.change(screen.getByLabelText(t('notificationTitle')), { target: { value: 'Illustration themes' } });
    fireEvent.click(screen.getByRole('button', { name: t('addPoll') }));
    fireEvent.change(screen.getByLabelText(t('question')), { target: { value: 'Which theme?' } });
    await user.selectOptions(screen.getByRole('combobox', { name: t('votingType') }), 'multiple');
    fireEvent.change(screen.getByLabelText(t('option', { number: '1' })), { target: { value: 'Theme 1' } });
    fireEvent.change(screen.getByLabelText(t('option', { number: '2' })), { target: { value: 'Theme 2' } });
    const images = screen.getByLabelText(/Option 1 images/);
    expect(images).not.toBeVisible();
    await user.click(within(screen.getByRole('group', { name: t('poll', { number: '1' }) })).getAllByText(t('images'), { exact: true })[0]!);
    expect(images).toBeVisible();
    await user.click(images);
    await user.paste('https://media.example.com/theme-1/a.png\n\nhttps://media.example.com/theme-1/b.png ');
    fireEvent.change(screen.getByLabelText(/^Deadline/), { target: { value: '2030-01-01T00:00' } });
    fireEvent.click(screen.getByRole('button', { name: t('publishAnnouncement') }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    const value = sendNotificationCommandCodec.decode(submitted).data;
    expect(value.polls[0]?.type).toBe('multiple');
    expect(value.polls[0]?.options[0]?.images).toEqual([
      { src: 'https://media.example.com/theme-1/a.png', alt: '' },
      { src: 'https://media.example.com/theme-1/b.png', alt: '' },
    ]);
    expect(value.polls[0]?.options[1]?.images).toBeUndefined();
  });
  it('keeps existing option images and their alt text when only wording changes', async () => {
    const illustrated = {
      ...notice,
      polls: [{
        ...notice.polls[0],
        options: [
          { id: first, label: 'Night', images: [{ src: 'https://media.example.com/night.png', alt: 'Night sketch' }] },
          { id: second, label: 'Day' },
        ],
      }],
    };
    let submitted: unknown;
    vi.stubGlobal('fetch', vi.fn(async (_path: string, options?: RequestInit) => {
      submitted = JSON.parse(options?.body as string) as unknown;
      return Response.json(adminNotificationCodec.encode(illustrated));
    }));
    render(<NotificationForm notification={illustrated} onSaved={() => undefined} onCancel={() => undefined} />);
    expect(screen.getByLabelText(/Option 1 images/)).toHaveValue('https://media.example.com/night.png');
    expect(screen.getByRole('textbox', { name: /Option 1 images/ })).toBeVisible();
    fireEvent.change(screen.getByLabelText(t('option', { number: '1' })), { target: { value: 'Nighttime' } });
    fireEvent.click(screen.getByRole('button', { name: t('save') }));
    await waitFor(() => expect(submitted).toBeDefined());
    const value = editNotificationCommandCodec.decode(submitted).data;
    expect(value.polls[0]?.options).toEqual([
      { id: first, label: 'Nighttime', images: [{ src: 'https://media.example.com/night.png', alt: 'Night sketch' }] },
      { id: second, label: 'Day' },
    ]);
  });
  it('renders Markdown previews without raw HTML or executable URLs', async () => {
    const user = userEvent.setup();
    render(<NotificationForm onSaved={() => undefined} onCancel={() => undefined} />);
    await user.click(screen.getByRole('textbox', { name: t('body') }));
    await user.paste('**Useful** <button>Unsafe button</button> [click](javascript:alert(1))');
    await user.click(screen.getByRole('button', { name: /^Preview$/ }));
    expect(screen.getByText('Useful')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Unsafe button' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'click' })).not.toBeInTheDocument();
  });
  it('previews the title, Markdown, and poll without publishing and preserves text across view changes', async () => {
    const user = userEvent.setup();
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    render(<NotificationForm notification={notice} onSaved={() => undefined} onCancel={() => undefined} />);
    await user.click(screen.getByRole('textbox', { name: t('body') }));
    await user.keyboard('{ControlOrMeta>}a{/ControlOrMeta}');
    await user.paste('**Updated message**');
    await user.click(screen.getByRole('button', { name: /^Preview$/ }));
    const preview = within(screen.getByRole('region', { name: t('preview') }));
    expect(preview.getByRole('heading', { name: 'Favorite theme' })).toBeVisible();
    expect(preview.getByText('Updated message')).toBeVisible();
    expect(preview.getByRole('radio', { name: 'Night' })).toBeDisabled();
    expect(preview.getByRole('radio', { name: 'Day' })).toBeDisabled();
    expect(fetch).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Split' }));
    expect(screen.getByRole('textbox', { name: t('body') })).toHaveTextContent('**Updated message**');
    expect(preview.getByText('Updated message')).toBeVisible();
    await user.click(screen.getByRole('button', { name: /^Source$/ }));
    expect(screen.queryByRole('region', { name: t('preview') })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: t('body') })).toHaveTextContent('**Updated message**');
  });

  it('previews only the image sources that publishing accepts', () => {
    render(<NotificationForm notification={notice} onSaved={() => undefined} onCancel={() => undefined} />);
    fireEvent.change(screen.getByLabelText(t('optionImages', { number: '1' })), {
      target: { value: 'http://media.example.com/plain.png\nhttps://media.example.com/night.png' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Preview$/ }));
    const preview = screen.getByRole('region', { name: t('preview') });
    expect([...preview.querySelectorAll('img')].map((image) => image.getAttribute('src'))).toEqual(['https://media.example.com/night.png']);
  });

  it.each([
    ['UNAUTHENTICATED', 401, 'Sign in to continue'],
    ['FORBIDDEN', 403, 'Access denied'],
  ] as const)('withdraws publishing controls when the server reports %s', async (code, status, message) => {
    vi.stubGlobal('fetch', withDirectory(async () => Response.json(notificationErrorCodec.encode({ code }), { status })));
    render(<PermissionAwareForm />);
    fireEvent.change(screen.getByLabelText(t('notificationTitle')), { target: { value: 'Community update' } });
    fireEvent.click(screen.getByRole('button', { name: t('publishAnnouncement') }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByRole('button', { name: t('publishAnnouncement') })).not.toBeInTheDocument();
  });

  it('withdraws editing controls if refreshing a conflict loses access', async () => {
    vi.stubGlobal('fetch', async (_path: string, options?: RequestInit) => options?.method === 'PUT'
      ? Response.json(notificationErrorCodec.encode({ code: 'CONTENT_REVISION_CONFLICT' }), { status: 409 })
      : Response.json(notificationErrorCodec.encode({ code: 'FORBIDDEN' }), { status: 403 }));
    render(<PermissionAwareForm editing />);
    fireEvent.click(screen.getByRole('button', { name: t('save') }));
    fireEvent.click(await screen.findByRole('button', { name: t('loadCurrent') }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Access denied'));
    expect(screen.queryByRole('button', { name: t('save') })).not.toBeInTheDocument();
  });

});
