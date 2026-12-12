import { describe, expect, it, vi } from 'vitest';

import { createVirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';

import { createBrowserFailureChannel } from '@daoyuan/monitoring/browser-failure-channel';
import { createFakeBrowserFailureReporter } from '@daoyuan/monitoring/testing/browser-failure-reporter';

type Failure = Readonly<{ failureId: string; operation: string }>;

const failureOf = (failureId: string) => (): Failure => ({ failureId, operation: 'render' });

describe('browser failure channel', () => {
  it('captures nothing until a reporter is installed', () => {
    const channel = createBrowserFailureChannel<Failure>();
    const createFailure = vi.fn(failureOf('first'));
    expect(channel.capture(new Error('early'), createFailure)).toBeUndefined();
    expect(createFailure).not.toHaveBeenCalled();
  });

  it('sends each error once and returns its first delivery afterwards', async () => {
    const channel = createBrowserFailureChannel<Failure>();
    const reporter = createFakeBrowserFailureReporter<Failure>();
    channel.setReporter(reporter);
    const error = new Error('render failed');

    const delivery = channel.capture(error, failureOf('first'));
    await expect(delivery).resolves.toBe(true);
    expect(channel.capture(error, failureOf('second'))).toBe(delivery);
    await expect(channel.send(error, failureOf('third'))).resolves.toBe('sent');
    expect(reporter.reports).toEqual([{ failure: { failureId: 'first', operation: 'render' }, error }]);
  });

  it('lets the first delivery decide later outcomes for the same error', async () => {
    const channel = createBrowserFailureChannel<Failure>();
    const reporter = createFakeBrowserFailureReporter<Failure>('rejected');
    channel.setReporter(reporter);
    const error = new Error('rejected');
    await expect(channel.send(error, failureOf('first'))).resolves.toBe('failed');

    reporter.settleAs('accepted');
    await expect(channel.send(error, failureOf('second'))).resolves.toBe('failed');
    expect(reporter.reports).toHaveLength(1);
    await expect(channel.send(new Error('accepted'), failureOf('third'))).resolves.toBe('sent');
  });

  it('keeps an error eligible while nothing was captured, as after an opt-out', async () => {
    const channel = createBrowserFailureChannel<Failure>();
    const reporter = createFakeBrowserFailureReporter<Failure>('not-captured');
    channel.setReporter(reporter);
    const error = new Error('raised after opt-out');
    expect(channel.capture(error, failureOf('first'))).toBeUndefined();
    await expect(channel.send(error, failureOf('first'))).resolves.toBe('unavailable');

    reporter.settleAs('accepted');
    await expect(channel.send(error, failureOf('first'))).resolves.toBe('sent');
    expect(reporter.reports).toHaveLength(3);
  });

  it('waits for the reporter the consented bootstrap installs', async () => {
    const channel = createBrowserFailureChannel<Failure>();
    const reporter = createFakeBrowserFailureReporter<Failure>();
    const error = new Error('on screen');
    const upload = channel.send(error, failureOf('shown'));

    channel.setReporter(reporter);
    await expect(upload).resolves.toBe('sent');
    expect(reporter.reports).toEqual([{ failure: { failureId: 'shown', operation: 'render' }, error }]);
  });

  it('stops waiting when no reporter arrives in time', async () => {
    const timers = createVirtualTimers();
    const channel = createBrowserFailureChannel<Failure>({ reporterTimeoutMs: 1_000, timers: timers.port });
    const upload = channel.send(new Error('blocked'), failureOf('blocked'));
    timers.advance(1_000);
    await expect(upload).resolves.toBe('unavailable');

    const reporter = createFakeBrowserFailureReporter<Failure>();
    channel.setReporter(reporter);
    expect(reporter.reports).toEqual([]);
  });

  it.each([
    [true, 'sent'],
    ['accepted', 'sent'],
    [false, 'failed'],
    ['rejected', 'failed'],
    ['unconfirmed', 'unconfirmed'],
  ] as const)('maps delivery evidence %s to %s', async (evidence, expected) => {
    const channel = createBrowserFailureChannel<Failure>();
    channel.setReporter(() => Promise.resolve(evidence));
    const error = new Error('render failed');
    await expect(channel.send(error, failureOf('first'))).resolves.toBe(expected);
    await expect(channel.capture(error, failureOf('second'))).resolves.toBe(expected === 'sent');
  });

  it('leaves failures recorded elsewhere to their owner', async () => {
    const channel = createBrowserFailureChannel<Failure>({
      isRecordedElsewhere: (error) => error instanceof Error && error.message === 'server',
    });
    const reporter = createFakeBrowserFailureReporter<Failure>();
    channel.setReporter(reporter);
    expect(channel.capture(new Error('server'), failureOf('server'))).toBeUndefined();
    await expect(channel.send(new Error('server'), failureOf('server'))).resolves.toBe('recorded');
    expect(reporter.reports).toEqual([]);
  });

  it('sends nothing for a failure without a record and remembers no primitive', async () => {
    const channel = createBrowserFailureChannel<Failure>();
    const reporter = createFakeBrowserFailureReporter<Failure>();
    channel.setReporter(reporter);
    expect(channel.capture(new Error('unrecorded'), () => null)).toBeUndefined();

    await expect(channel.send('thrown text', failureOf('first'))).resolves.toBe('sent');
    await expect(channel.send('thrown text', failureOf('second'))).resolves.toBe('sent');
    expect(reporter.reports.map(({ failure }) => failure.failureId)).toEqual(['first', 'second']);
  });

  it('never lets an observability failure escape', async () => {
    const channel = createBrowserFailureChannel<Failure>({
      isRecordedElsewhere: () => { throw new Error('inspection failed'); },
    });
    channel.setReporter(() => { throw new Error('reporter failed'); });
    expect(channel.capture(new Error('first'), failureOf('first'))).toBeUndefined();
    await expect(channel.send(new Error('first'), failureOf('first'))).resolves.toBe('failed');
    await expect(channel.send(new Error('second'), () => { throw new Error('record failed'); }))
      .resolves.toBe('failed');

    channel.setReporter(() => Promise.reject(new Error('transport failed')));
    await expect(channel.send(new Error('third'), failureOf('third'))).resolves.toBe('failed');
  });
});
