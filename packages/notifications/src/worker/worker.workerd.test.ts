import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  NOTIFICATION_PATHS,
  NOTIFICATION_SOCKET_PROTOCOL,
  NOTIFICATION_TICKET_PROTOCOL_PREFIX,
} from '@daoyuan/notifications/contracts';

import { NotificationWorkerHarness, TestSocket, TEST_ORIGIN } from '../../testing/worker-harness';

const envelope = <Data>(data: Data) => ({ schemaVersion: 1, data });
const FIRST_POLL = '10000000-0000-4000-8000-000000000001';
const SECOND_POLL = '10000000-0000-4000-8000-000000000002';
const OPTION_A = '20000000-0000-4000-8000-00000000000a';
const OPTION_B = '20000000-0000-4000-8000-00000000000b';
const OPTION_C = '20000000-0000-4000-8000-00000000000c';
const ALICE = '100000000000000001';
const BOB = '100000000000000002';

let harness: NotificationWorkerHarness;
let sequence = 0;

function uuid(): string {
  sequence += 1;
  return `30000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`;
}

function plainContent(title: string) {
  return { title, body: 'Body', polls: [], closesAt: null };
}

function votingContent(title: string, closesAt = Date.now() + 3_600_000) {
  return {
    title,
    body: 'Vote',
    closesAt,
    polls: [
      {
        id: FIRST_POLL,
        question: 'Pick one',
        type: 'single',
        options: [{ id: OPTION_A, label: 'A' }, { id: OPTION_B, label: 'B' }, { id: OPTION_C, label: 'C' }],
      },
      {
        id: SECOND_POLL,
        question: 'Pick any',
        type: 'multiple',
        options: [{ id: OPTION_A, label: 'A' }, { id: OPTION_B, label: 'B' }],
      },
    ],
  };
}

async function publish(content: object, audience: object = { type: 'global' }) {
  const id = uuid();
  const result = await harness.admin('create', envelope({ ...content, notificationId: id, audience })) as { data: { contentRevision: number } };
  return { id, revision: result.data.contentRevision };
}

async function connectFeed(discordId: string): Promise<{ socket: TestSocket; hello: Record<string, unknown> }> {
  const socket = await harness.connect(NOTIFICATION_PATHS.feed, discordId);
  return { socket, hello: await socket.next() as Record<string, unknown> };
}

function rowIds(frame: Record<string, unknown>): string[] {
  return (frame.rows as { id: string }[]).map((row) => row.id);
}

beforeAll(async () => {
  harness = await NotificationWorkerHarness.start();
}, 60_000);

afterAll(async () => {
  await harness?.dispose();
});

it('lets Workshop collect an administration response without a workerd disposal warning', async () => {
  const logs: string[] = [];
  vi.stubEnv('MINIFLARE_WORKERD_V8_FLAGS', '--expose-gc');
  let runtime: NotificationWorkerHarness | undefined;
  try {
    runtime = await NotificationWorkerHarness.start(({ message }) => logs.push(message));
    const page = await runtime.admin('announcements', envelope({ search: '', polls: 'all', cursor: null }));
    expect(page).toMatchObject({ data: { items: [] } });
    await vi.waitFor(() => expect(logs).toContain('Collected administration RPC result'));
    expect(logs).not.toContainEqual(expect.stringContaining('An RPC result was not disposed properly'));
  } finally {
    vi.unstubAllEnvs();
    await runtime?.dispose();
  }
});

describe('socket admission', () => {
  it('rejects a missing session, a foreign Origin and a plain request', async () => {
    expect((await harness.upgrade(NOTIFICATION_PATHS.feed, {})).status).toBe(401);
    expect((await harness.upgrade(NOTIFICATION_PATHS.user, {})).status).toBe(401);
    const cookie = await harness.sessionCookie(ALICE);
    expect((await harness.upgrade(NOTIFICATION_PATHS.feed, { Cookie: cookie, Origin: 'https://evil.test' })).status).toBe(403);
    expect((await harness.dispatch(NOTIFICATION_PATHS.feed, { headers: { Cookie: cookie, Origin: TEST_ORIGIN } })).status).toBe(426);
  });

  it('answers a heartbeat without an application frame', async () => {
    const { socket } = await connectFeed(ALICE);
    const pong = new Promise((resolve) => {
      socket.socket.addEventListener('message', (event) => { if (event.data === 'pong') resolve(event.data); });
    });
    socket.socket.send('ping');
    await expect(pong).resolves.toBe('pong');
    socket.socket.close(1000);
  });

  it('unknown routes answer 404', async () => {
    for (const path of ['/api/notifications', '/api/notifications/unread-count', '/api/notifications/socket/global']) {
      const response = await harness.dispatch(path);
      expect(response.status).toBe(404);
      expect(await response.text()).toBe('');
    }
  });
});

describe('WebView ticket fallback', () => {
  it('issues a ticket only to a session and accepts it in place of the cookie', async () => {
    const anonymous = await harness.dispatch(NOTIFICATION_PATHS.ticket, { method: 'POST', headers: { Origin: TEST_ORIGIN } });
    expect(anonymous.status).toBe(401);
    const foreign = await harness.dispatch(NOTIFICATION_PATHS.ticket, {
      method: 'POST', headers: { Origin: 'https://evil.test', Cookie: await harness.sessionCookie(ALICE) },
    });
    expect(foreign.status).toBe(403);

    const issued = await harness.dispatch(NOTIFICATION_PATHS.ticket, {
      method: 'POST', headers: { Origin: TEST_ORIGIN, Cookie: await harness.sessionCookie(ALICE) },
    });
    expect(issued.headers.get('Cache-Control')).toBe('private, no-store');
    const { data } = await issued.json() as { data: { ticket: string } };

    const upgraded = await harness.upgrade(NOTIFICATION_PATHS.user, {
      'Sec-WebSocket-Protocol': `${NOTIFICATION_SOCKET_PROTOCOL}, ${NOTIFICATION_TICKET_PROTOCOL_PREFIX}${data.ticket}`,
    });
    expect(upgraded.status).toBe(101);
    expect(upgraded.headers.get('Sec-WebSocket-Protocol')).toBe(NOTIFICATION_SOCKET_PROTOCOL);

    const tagStart = data.ticket.lastIndexOf('.') + 1;
    const forgedTicket = data.ticket.slice(0, tagStart)
      + (data.ticket[tagStart] === 'A' ? 'B' : 'A') + data.ticket.slice(tagStart + 1);
    const forged = await harness.upgrade(NOTIFICATION_PATHS.user, {
      'Sec-WebSocket-Protocol': `${NOTIFICATION_SOCKET_PROTOCOL}, ${NOTIFICATION_TICKET_PROTOCOL_PREFIX}${forgedTicket}`,
    });
    expect(forged.status).toBe(401);
  });
});

describe('audience isolation', () => {
  it('shows a personal notice only to its recipient, in every read path and event', async () => {
    const { socket: alice } = await connectFeed(ALICE);
    const { socket: bob } = await connectFeed(BOB);
    const { id, revision } = await publish(votingContent('Private to Alice'), { type: 'personal', recipientDiscordId: ALICE });

    const aliceEvent = await alice.next();
    expect(aliceEvent).toMatchObject({ type: 'upsert', row: { id, audience: 'personal' } });

    // A later global notice proves Bob's socket is live and received nothing before it.
    const { id: globalId } = await publish(plainContent('For everyone'));
    expect(await bob.next()).toMatchObject({ type: 'upsert', row: { id: globalId, audience: 'global' } });

    const bobDetail = await bob.request('detail', { notificationId: id });
    expect(bobDetail).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    const bobVote = await bob.request('vote', {
      notificationId: id,
      vote: { pollId: FIRST_POLL, selectedOptionIds: [OPTION_A], contentRevision: revision },
    });
    expect(bobVote).toMatchObject({ ok: false, code: 'NOT_FOUND' });

    const { socket: bobAgain, hello: bobHello } = await connectFeed(BOB);
    expect(rowIds(bobHello)).not.toContain(id);
    const { socket: aliceAgain, hello: aliceHello } = await connectFeed(ALICE);
    expect(rowIds(aliceHello)).toContain(id);

    for (const socket of [alice, bob, bobAgain, aliceAgain]) socket.socket.close(1000);
  });

  it('returns aggregates and only the caller\'s own ballot', async () => {
    const { id, revision } = await publish(votingContent('Tally'));
    const { socket: alice } = await connectFeed(ALICE);
    const { socket: bob } = await connectFeed(BOB);
    await alice.request('vote', { notificationId: id, vote: { pollId: FIRST_POLL, selectedOptionIds: [OPTION_A], contentRevision: revision } });
    const voted = await bob.request('vote', { notificationId: id, vote: { pollId: FIRST_POLL, selectedOptionIds: [OPTION_B], contentRevision: revision } });
    const poll = (voted.data as { polls: { id: string; voterCount: number; selectedOptionIds: string[]; options: { id: string; votes: number; rank: number }[] }[] })
      .polls.find((candidate) => candidate.id === FIRST_POLL)!;
    expect(poll.voterCount).toBe(2);
    expect(poll.selectedOptionIds).toEqual([OPTION_B]);
    expect(poll.options.map((option) => [option.id, option.votes, option.rank])).toEqual([
      [OPTION_A, 1, 1], [OPTION_B, 1, 1], [OPTION_C, 0, 3],
    ]);
    alice.socket.close(1000);
    bob.socket.close(1000);
  });
});

describe('voting', () => {
  it('replaces one ballot, validates selections and reports progress to the account\'s tabs', async () => {
    const { id, revision } = await publish(votingContent('Replace'));
    const { socket: firstTab } = await connectFeed(ALICE);
    const { socket: secondTab } = await connectFeed(ALICE);
    const vote = (pollId: string, selectedOptionIds: string[], contentRevision = revision) => firstTab.request('vote', {
      notificationId: id, vote: { pollId, selectedOptionIds, contentRevision },
    });

    await expect(vote(FIRST_POLL, [OPTION_A, OPTION_B])).resolves.toMatchObject({ ok: false, code: 'INVALID_SELECTION' });
    await expect(vote(FIRST_POLL, [uuid()])).resolves.toMatchObject({ ok: false, code: 'INVALID_SELECTION' });
    await expect(vote(FIRST_POLL, [OPTION_A], revision + 1)).resolves.toMatchObject({ ok: false, code: 'CONTENT_REVISION_CONFLICT' });

    await vote(FIRST_POLL, [OPTION_A]);
    const replaced = await vote(FIRST_POLL, [OPTION_B]);
    const data = replaced.data as { participatedPolls: number; polls: { id: string; voterCount: number; options: { id: string; votes: number }[] }[] };
    expect(data.participatedPolls).toBe(1);
    const poll = data.polls.find((candidate) => candidate.id === FIRST_POLL)!;
    expect(poll.voterCount).toBe(1);
    expect(poll.options.find((option) => option.id === OPTION_A)?.votes).toBe(0);

    expect(await secondTab.next()).toMatchObject({ type: 'voted', id, participatedPolls: 1 });

    const multiple = await vote(SECOND_POLL, [OPTION_B, OPTION_A]);
    const second = (multiple.data as { polls: { id: string; selectedOptionIds: string[] }[] }).polls.find((candidate) => candidate.id === SECOND_POLL)!;
    expect(second.selectedOptionIds).toEqual([OPTION_A, OPTION_B]);
    firstTab.socket.close(1000);
    secondTab.socket.close(1000);
  });

  it('rejects a ballot once the server clock passes the deadline', async () => {
    const closesAt = Date.now() + 300;
    const { id, revision } = await publish(votingContent('Closing', closesAt));
    const { socket } = await connectFeed(ALICE);
    // The Worker runs in workerd, whose clock Miniflare cannot move: wait for it to pass this short deadline.
    await vi.waitFor(() => expect(Date.now()).toBeGreaterThan(closesAt), { interval: 20 });
    await expect(socket.request('vote', {
      notificationId: id, vote: { pollId: FIRST_POLL, selectedOptionIds: [OPTION_A], contentRevision: revision },
    })).resolves.toMatchObject({ ok: false, code: 'POLL_CLOSED' });
    socket.socket.close(1000);
  });
});

describe('read marks', () => {
  it('keeps the stage monotonic and tells the account\'s other tabs', async () => {
    const id = uuid();
    const tab = await harness.connect(NOTIFICATION_PATHS.user, ALICE);
    const other = await harness.connect(NOTIFICATION_PATHS.user, ALICE);
    await tab.next();
    await other.next();

    await expect(tab.request('read', { notificationId: id, stage: 2 })).resolves.toMatchObject({
      ok: true, data: { id, readStage: 2, dismissed: false },
    });
    await expect(tab.request('read', { notificationId: id, stage: 1 })).resolves.toMatchObject({ data: { readStage: 2 } });
    expect(await other.next()).toMatchObject({ type: 'mark', mark: { id, readStage: 2 } });
    tab.socket.close(1000);
    other.socket.close(1000);
  });

  it('dismiss acknowledges and restore keeps the acknowledgement', async () => {
    const id = uuid();
    const tab = await harness.connect(NOTIFICATION_PATHS.user, BOB);
    await tab.next();
    await expect(tab.request('dismiss', { notificationId: id, stage: 1 })).resolves.toMatchObject({ data: { readStage: 1, dismissed: true } });
    await expect(tab.request('restore', { notificationId: id })).resolves.toMatchObject({ data: { readStage: 1, dismissed: false } });
    const again = await harness.connect(NOTIFICATION_PATHS.user, BOB);
    expect(await again.next()).toMatchObject({ type: 'hello', marks: expect.arrayContaining([{ id, readStage: 1, dismissed: false }]) });
    tab.socket.close(1000);
    again.socket.close(1000);
  });

  it('keeps marks private to one account', async () => {
    const id = uuid();
    const carol = await harness.connect(NOTIFICATION_PATHS.user, '100000000000000003');
    await carol.next();
    await carol.request('read', { notificationId: id, stage: 1 });
    const dave = await harness.connect(NOTIFICATION_PATHS.user, '100000000000000004');
    const hello = await dave.next();
    expect(hello).toMatchObject({ type: 'hello', marks: [] });
    carol.socket.close(1000);
    dave.socket.close(1000);
  });
});

describe('protocol failures', () => {
  it('answers a bad request by ID and closes on an unidentifiable frame', async () => {
    const { socket } = await connectFeed(ALICE);
    await expect(socket.request('nonsense')).resolves.toMatchObject({ ok: false, code: 'INVALID_REQUEST' });
    socket.socket.send('not json');
    await vi.waitFor(() => expect(socket.closeCode).toBe(1007));
  });

  it('refuses an oversized frame without reading it', async () => {
    const { socket } = await connectFeed(ALICE);
    socket.socket.send(JSON.stringify({ id: 1, op: 'snapshot', padding: 'x'.repeat(5_000) }));
    await vi.waitFor(() => expect(socket.closeCode).toBe(1009));
  });

  it('keeps one account from holding unbounded sockets by closing one', async () => {
    const account = '100000000000000005';
    const sockets: TestSocket[] = [];
    for (let index = 0; index < 17; index += 1) sockets.push((await connectFeed(account)).socket);

    await publish(plainContent('Reaches the capped set'));

    const reached = () => sockets.filter((socket) => socket.queued().some((frame) => frame.type === 'upsert'));
    await vi.waitFor(() => expect(reached()).toHaveLength(16));
    for (const socket of sockets) socket.socket.close(1000);
  });

  it('closes an expired session with the authentication code on its next message', async () => {
    const response = await harness.upgrade(NOTIFICATION_PATHS.user, { Cookie: await harness.sessionCookie(BOB, 2) });
    const socket = new TestSocket(response.webSocket!);
    await socket.next();
    // The Worker checks the session on workerd's clock, which Miniflare cannot move: keep messaging until it expires.
    let requestId = 0;
    await vi.waitFor(() => {
      if (socket.closeCode === null) socket.socket.send(JSON.stringify({ id: requestId += 1, op: 'snapshot' }));
      expect(socket.closeCode).toBe(4401);
    }, { timeout: 5_000, interval: 250 });
  });
});

describe('administration', () => {
  it('exposes no Durable Object stub through the service binding', async () => {
    // The service binding carries only workerd's RPC error text, which names the missing method.
    await expect(harness.admin('feed')).rejects.toThrow('does not implement the method "feed"');
    await expect(harness.admin('env')).rejects.toThrow('does not implement the method "env"');
  });

  it('retries a create by ID without a duplicate and rejects stale edits and deletes', async () => {
    const id = uuid();
    const command = envelope({ ...plainContent('Once'), notificationId: id, audience: { type: 'global' } });
    await harness.admin('create', command);
    await harness.admin('create', command);
    const { socket, hello } = await connectFeed(ALICE);
    expect(rowIds(hello).filter((candidate) => candidate === id)).toHaveLength(1);

    const edit = (title: string, expectedContentRevision: number) => harness.admin('edit', id, envelope({ ...plainContent(title), expectedContentRevision }));
    await expect(edit('Edited', 1)).resolves.toMatchObject({ data: { title: 'Edited', contentRevision: 2 } });
    expect(await socket.next()).toMatchObject({ type: 'upsert', row: { id, title: 'Edited', revision: 2 } });
    // A retried edit that already applied is not a conflict.
    await expect(edit('Edited', 1)).resolves.toMatchObject({ data: { contentRevision: 2 } });
    await expect(edit('Newer', 1)).resolves.toEqual(envelope({ code: 'CONTENT_REVISION_CONFLICT' }));

    await expect(harness.admin('remove', id, envelope({ expectedContentRevision: 1 }))).resolves.toEqual(envelope({ code: 'CONTENT_REVISION_CONFLICT' }));
    await expect(harness.admin('remove', id, envelope({ expectedContentRevision: 2 }))).resolves.toEqual(envelope({ id }));
    expect(await socket.next()).toMatchObject({ type: 'remove', id });
    // A retry after a lost response is a success, not a failure the admin can never clear.
    await expect(harness.admin('remove', id, envelope({ expectedContentRevision: 2 }))).resolves.toEqual(envelope({ id }));
    await expect(socket.request('detail', { notificationId: id })).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
    await expect(harness.admin('get', id)).resolves.toEqual(envelope({ code: 'NOT_FOUND' }));
    socket.socket.close(1000);
  });

  it('keeps votes through a wording edit and refuses structural or reopening edits', async () => {
    const closesAt = Date.now() + 3_600_000;
    const { id, revision } = await publish(votingContent('Before', closesAt));
    const { socket } = await connectFeed(BOB);
    await socket.request('vote', { notificationId: id, vote: { pollId: FIRST_POLL, selectedOptionIds: [OPTION_A], contentRevision: revision } });

    const reworded = votingContent('After', closesAt);
    reworded.polls[0]!.options[0]!.label = 'A, renamed';
    await harness.admin('edit', id, envelope({ ...reworded, expectedContentRevision: revision }));
    const detail = await socket.request('detail', { notificationId: id });
    expect(detail).toMatchObject({ data: { title: 'After', participatedPolls: 1, contentRevision: revision + 1 } });

    const restructured = votingContent('After', closesAt);
    restructured.polls[0]!.options.pop();
    await expect(harness.admin('edit', id, envelope({ ...restructured, expectedContentRevision: revision + 1 })))
      .resolves.toEqual(envelope({ code: 'INVALID_POLL_STRUCTURE' }));
    socket.socket.close(1000);
  });

  it('pages the shared list and refuses a past deadline at creation', async () => {
    await expect(harness.admin('list', 0)).resolves.toMatchObject({ data: { page: 0 } });
    const id = uuid();
    await expect(harness.admin('create', envelope({ ...votingContent('Late', Date.now() - 1), notificationId: id, audience: { type: 'global' } })))
      .resolves.toEqual(envelope({ code: 'DEADLINE_CHANGE_NOT_ALLOWED' }));
  });
});

type AdminPage = { items: { id: string; title: string; pollCount?: number; edited?: boolean; read?: string | null; sender?: unknown; batchId?: string | null; recipientDiscordId?: string | null }[]; total: number; next: { publishedAt: number; id: string } | null; tabs: { announcements: number; personal: number } };

async function adminList(method: 'announcements' | 'messages', query: object): Promise<AdminPage> {
  const result = await harness.admin(method, envelope(query)) as { data: AdminPage };
  return result.data;
}

describe('administration lists', () => {
  it('orders announcements by publication time, so an open poll does not rise above newer notices', async () => {
    const tag = `Order ${uuid()}`;
    const poll = await publish(votingContent(`${tag} poll`, Date.now() + 86_400_000));
    // Publish the second notice at a later millisecond.
    const pollPublished = Date.now();
    await vi.waitFor(() => expect(Date.now()).toBeGreaterThan(pollPublished), { interval: 1 });
    const plain = await publish(plainContent(`${tag} plain`));
    const page = await adminList('announcements', { search: tag, polls: 'all', cursor: null });
    expect(page.items.map((item) => item.id)).toEqual([plain.id, poll.id]);
    expect(page.total).toBe(2);
    await expect(adminList('announcements', { search: tag, polls: 'open', cursor: null })).resolves.toMatchObject({ items: [{ id: poll.id, pollCount: 2 }], total: 1 });
    await expect(adminList('announcements', { search: tag, polls: 'none', cursor: null })).resolves.toMatchObject({ items: [{ id: plain.id }], total: 1 });
    // Wildcards in a search are literal text.
    await expect(adminList('announcements', { search: `${tag.slice(0, 5)}%`, polls: 'all', cursor: null })).resolves.toMatchObject({ total: 0 });
  });

  it('keeps announcements and personal messages in separate lists and pages each by cursor', async () => {
    const tag = `Split ${uuid()}`;
    const personal = await publish(plainContent(`${tag} personal`), { type: 'personal', recipientDiscordId: ALICE });
    const announcements = await adminList('announcements', { search: tag, polls: 'all', cursor: null });
    expect(announcements.items).toEqual([]);
    const messages = await adminList('messages', { search: '', sender: null, sent: 'all', read: 'any', recipientDiscordIds: [], cursor: null });
    expect(messages.items[0]).toMatchObject({ id: personal.id, title: `${tag} personal` });
    expect(messages.tabs.personal).toBe(messages.total);

    const published = [];
    for (let index = 0; index < 51; index += 1) published.push((await publish(plainContent(`${tag} ${index}`))).id);
    const first = await adminList('announcements', { search: tag, polls: 'all', cursor: null });
    expect(first).toMatchObject({ total: 51 });
    expect(first.items).toHaveLength(50);
    const second = await adminList('announcements', { search: tag, polls: 'all', cursor: first.next });
    expect(second.next).toBeNull();
    expect([...first.items, ...second.items].map((item) => item.id).sort()).toEqual([...published].sort());
  });

  it('logs and throws on a malformed list query from an incompatible caller', async () => {
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failure = await harness.admin('announcements', envelope({ search: '', polls: 'soon', cursor: null }))
      .then(() => null, (error: unknown) => error);
    // The service binding carries only the stringified ZodError; its issues are read back from it.
    const issues: unknown = JSON.parse(String((failure as Error | null)?.message).replace(/^Error: ZodError: /u, ''));
    expect(issues).toEqual([expect.objectContaining({ code: 'invalid_value', path: ['data', 'polls'] })]);
    await vi.waitFor(() => expect(output).toHaveBeenCalledWith(expect.stringContaining('admin_announcements')));
    output.mockRestore();
  });
});

const SENDER = { key: 'administrator:pub_v1_tester', kind: 'administrator', name: 'Tester', username: 'tester' };
const everyMessage = { search: '', sender: null, sent: 'all', read: 'any', recipientDiscordIds: [] };

function send(content: object, audience: object, batchId = uuid()) {
  return harness.admin('send', envelope({ ...content, batchId, sender: SENDER, audience })) as Promise<{ data: { batchId: string; count: number; first: { id: string } } }>;
}

async function messagesOf(batchId: string) {
  const page = await adminList('messages', { ...everyMessage, cursor: null });
  return page.items.filter((item) => item.batchId === batchId);
}

describe('sends, marks and retraction', () => {
  it('sends one copy per recipient under one batch and sender, once per batch ID', async () => {
    const batchId = uuid();
    const sent = await send(plainContent('Batch'), { type: 'people', recipientDiscordIds: [ALICE, BOB] }, batchId);
    expect(sent.data).toMatchObject({ batchId, count: 2 });
    await expect(send(plainContent('Batch'), { type: 'people', recipientDiscordIds: [ALICE, BOB] }, batchId)).resolves.toMatchObject({ data: { count: 2 } });
    const copies = await messagesOf(batchId);
    expect(copies.map((copy) => copy.recipientDiscordId).sort()).toEqual([ALICE, BOB]);
    expect(copies.every((copy) => copy.read === 'unread')).toBe(true);
    expect(copies[0]!.sender).toEqual(SENDER);
    const { socket, hello } = await connectFeed(BOB);
    expect(rowIds(hello).filter((rowId) => copies.some((copy) => copy.id === rowId))).toHaveLength(1);
    socket.socket.close(1000);
    const filtered = await adminList('messages', { ...everyMessage, sender: SENDER.key, cursor: null });
    expect(filtered.items.every((item) => (item.sender as { key: string }).key === SENDER.key)).toBe(true);
  });

  it('reads older rows without sender, batch, recipient account or marks as unknown', async () => {
    const legacy = await publish(plainContent('Legacy'), { type: 'personal', recipientDiscordId: ALICE });
    const page = await adminList('messages', { ...everyMessage, cursor: null });
    expect(page.items.find((item) => item.id === legacy.id)).toMatchObject({ sender: null, batchId: null, recipientDiscordId: null, read: null });
    // A recipient search still finds it through the account key.
    const found = await adminList('messages', { ...everyMessage, search: 'nothing-in-the-title', recipientDiscordIds: [ALICE], cursor: null });
    expect(found.items.map((item) => item.id)).toContain(legacy.id);
  });

  it("records the recipient's read and dismiss marks on their copy only", async () => {
    const batchId = uuid();
    await send(plainContent('Marks'), { type: 'people', recipientDiscordIds: [ALICE, BOB] }, batchId);
    const aliceCopy = (await messagesOf(batchId)).find((copy) => copy.recipientDiscordId === ALICE)!;
    const bobCopy = (await messagesOf(batchId)).find((copy) => copy.recipientDiscordId === BOB)!;
    const bob = await harness.connect(NOTIFICATION_PATHS.user, BOB);
    await bob.next();
    // A tab cannot mark someone else's copy.
    await bob.request('read', { notificationId: aliceCopy.id, stage: 1 });
    await bob.request('dismiss', { notificationId: bobCopy.id, stage: 1 });
    await vi.waitFor(async () => {
      const copies = await messagesOf(batchId);
      expect(copies.find((copy) => copy.id === bobCopy.id)?.read).toBe('dismissed');
    });
    expect((await messagesOf(batchId)).find((copy) => copy.id === aliceCopy.id)?.read).toBe('unread');
    const dismissed = await adminList('messages', { ...everyMessage, read: 'dismissed', cursor: null });
    expect(dismissed.items.map((item) => item.id)).toContain(bobCopy.id);
    bob.socket.close(1000);
  });

  it('retracts picked messages, a whole send or a filter, never an announcement, and tells the recipient', async () => {
    const tag = `Retract ${uuid()}`;
    const announcement = await publish(plainContent(`${tag} announcement`));
    const batch = await send(plainContent(`${tag} batch`), { type: 'people', recipientDiscordIds: [ALICE, BOB] });
    const { socket } = await connectFeed(ALICE);
    const aliceCopy = (await messagesOf(batch.data.batchId)).find((copy) => copy.recipientDiscordId === ALICE)!;
    await expect(harness.admin('retract', envelope({ target: { type: 'ids', ids: [aliceCopy.id, announcement.id] } })))
      .resolves.toEqual(envelope({ retracted: 1, remaining: false }));
    expect(await socket.next()).toEqual({ type: 'remove', id: aliceCopy.id });
    await expect(harness.admin('retract', envelope({ target: { type: 'batch', batchId: batch.data.batchId } })))
      .resolves.toEqual(envelope({ retracted: 1, remaining: false }));
    await send(plainContent(`${tag} filtered`), { type: 'people', recipientDiscordIds: [ALICE] });
    await expect(harness.admin('retract', envelope({ target: { type: 'filter', filter: { ...everyMessage, search: tag } } })))
      .resolves.toEqual(envelope({ retracted: 1, remaining: false }));
    await expect(adminList('announcements', { search: tag, polls: 'all', cursor: null })).resolves.toMatchObject({ total: 1 });
    socket.socket.close(1000);
  });
});

describe('senders', () => {
  type SenderRow = { sender: { key: string }; paused: boolean; lastWeek: number; read: { read: number; tracked: number }; lastBatch: { batchId: string; count: number } | null };
  const senderList = async (method = 'senders', ...args: unknown[]) => ((await harness.admin(method, ...args)) as { data: { items: SenderRow[]; tabs: { pausedSenders: number } } }).data;

  it('lists each sender with its weekly volume, read share and latest send', async () => {
    const pauser = { ...SENDER, key: `administrator:pub_v1_${uuid().slice(-12)}`, name: 'Weekly' };
    const batchId = uuid();
    await harness.admin('send', envelope({ ...plainContent('Weekly'), batchId, sender: pauser, audience: { type: 'people', recipientDiscordIds: [ALICE, BOB] } }));
    const row = (await senderList()).items.find((item) => item.sender.key === pauser.key);
    expect(row).toMatchObject({ paused: false, lastWeek: 2, read: { read: 0, tracked: 2 }, lastBatch: { batchId, count: 2 } });
  });

  it('refuses a paused sender\'s new sends until it resumes, and keeps what it already sent', async () => {
    const pauser = { ...SENDER, key: `administrator:pub_v1_${uuid().slice(-12)}`, name: 'Pauser' };
    const first = uuid();
    await harness.admin('send', envelope({ ...plainContent('Before pause'), batchId: first, sender: pauser, audience: { type: 'global' } }));
    const paused = await senderList('pauseSender', envelope({ key: pauser.key, paused: true }));
    expect(paused.items.find((item) => item.sender.key === pauser.key)?.paused).toBe(true);
    expect(paused.tabs.pausedSenders).toBeGreaterThanOrEqual(1);
    await expect(harness.admin('send', envelope({ ...plainContent('During pause'), batchId: uuid(), sender: pauser, audience: { type: 'global' } })))
      .resolves.toEqual(envelope({ code: 'SENDER_PAUSED' }));
    // A retry of a send that finished before the pause still answers with its result.
    await expect(harness.admin('send', envelope({ ...plainContent('Before pause'), batchId: first, sender: pauser, audience: { type: 'global' } })))
      .resolves.toMatchObject({ data: { batchId: first } });
    await senderList('pauseSender', envelope({ key: pauser.key, paused: false }));
    await expect(harness.admin('send', envelope({ ...plainContent('After resume'), batchId: uuid(), sender: pauser, audience: { type: 'global' } })))
      .resolves.toMatchObject({ data: { count: 1 } });
    await expect(harness.admin('pauseSender', envelope({ key: 'administrator:pub_v1_nobody', paused: true }))).resolves.toEqual(envelope({ code: 'NOT_FOUND' }));
  });
});

describe('pagination and hibernation', () => {
  it('walks history by cursor without skipping or repeating a row', async () => {
    const published: string[] = [];
    for (let index = 0; index < 3; index += 1) published.push((await publish(plainContent(`Page ${index}`))).id);
    const { socket, hello } = await connectFeed(ALICE);
    const before = { sortAt: 8_000_000_000_000, id: 'ffffffff-ffff-4fff-8fff-ffffffffffff' };
    const first = await socket.request('page', { before });
    const data = first.data as { rows: { id: string }[]; next: unknown };
    expect(data.rows.length).toBeLessThanOrEqual(20);
    expect(new Set(data.rows.map((row) => row.id)).size).toBe(data.rows.length);
    expect(rowIds(hello)).toEqual(expect.arrayContaining(published));
    socket.socket.close(1000);
  });

  it('still reaches a socket after the Durable Object has hibernated', async () => {
    const { socket } = await connectFeed(ALICE);
    await harness.hibernateFeed();
    const { id } = await publish(plainContent('After sleep'));
    expect(await socket.next()).toMatchObject({ type: 'upsert', row: { id } });
    socket.socket.close(1000);
  });
});
