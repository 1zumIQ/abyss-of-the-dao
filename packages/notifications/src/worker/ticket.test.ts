import { jwtDecrypt } from 'jose';
import { expect, it, vi } from 'vitest';

import { readFailureKind } from '@daoyuan/effect-kit/failure-run';
import { runPromise } from '@daoyuan/effect-kit/run';

import { issueNotificationTicket, verifyNotificationTicket } from './ticket';

vi.mock('jose', async (original) => {
  const jose = await original<typeof import('jose')>();
  return { ...jose, jwtDecrypt: vi.fn(jose.jwtDecrypt) };
});

const now = Date.UTC(2026, 11, 1);
const secret = new Uint8Array(32).fill(7);
const identity = { account: 'account-key', expiresAt: now + 3_600_000 };

it('answers null for a ticket that is expired, foreign or outlives its session', async () => {
  const ticket = await issueNotificationTicket(identity, secret, now);
  const verify = (candidate: string, key = secret, at = now) => runPromise(verifyNotificationTicket(candidate, key, at));

  expect(await verify(ticket)).toEqual(identity);
  expect(await verify(ticket, secret, now + 61_000)).toBeNull();
  expect(await verify(ticket, new Uint8Array(32).fill(8))).toBeNull();
  expect(await verify('not-a-ticket')).toBeNull();
  expect(await verify(await issueNotificationTicket({ ...identity, expiresAt: now }, secret, now))).toBeNull();
});

it('fails instead of rejecting the ticket when this server cannot decrypt', async () => {
  const fault = new Error('Web Crypto is unavailable');
  vi.mocked(jwtDecrypt).mockRejectedValueOnce(fault);

  await expect(runPromise(verifyNotificationTicket('ticket', secret, now))).rejects.toBe(fault);
  expect(readFailureKind(fault)).toBe('defect');
});
