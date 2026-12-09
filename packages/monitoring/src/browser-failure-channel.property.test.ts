import { describe, expect, it } from 'vitest';

import {
  createBrowserFailureChannel,
  type BrowserFailureReporter,
  type BrowserFailureUpload,
} from '@daoyuan/monitoring/browser-failure-channel';

type Failure = Readonly<{ failureId: string }>;

// What a reporter can do with one failure, and the upload outcome the channel documents for it.
const REPORTER_OUTCOMES = [
  { name: 'resolves true', report: () => Promise.resolve(true), upload: 'sent' },
  { name: 'resolves accepted', report: () => Promise.resolve('accepted' as const), upload: 'sent' },
  { name: 'resolves false', report: () => Promise.resolve(false), upload: 'failed' },
  { name: 'resolves rejected', report: () => Promise.resolve('rejected' as const), upload: 'failed' },
  { name: 'resolves unconfirmed', report: () => Promise.resolve('unconfirmed' as const), upload: 'unconfirmed' },
  { name: 'rejects', report: () => Promise.reject(new Error('transport')), upload: 'failed' },
  { name: 'captures nothing', report: () => undefined, upload: 'unavailable' },
  { name: 'throws', report: () => { throw new Error('reporter'); }, upload: 'failed' },
] as const satisfies readonly Readonly<{
  name: string;
  report: () => ReturnType<BrowserFailureReporter<Failure>>;
  upload: BrowserFailureUpload;
}>[];

const FAILURE_FACTORIES = [
  { name: 'a failure', create: (): Failure | null => ({ failureId: 'f' }), upload: undefined },
  { name: 'no failure', create: (): Failure | null => null, upload: 'unavailable' },
  { name: 'a throwing factory', create: (): Failure | null => { throw new Error('factory'); }, upload: 'failed' },
] as const;

const RECORDED_ELSEWHERE = [
  { name: 'reported here', check: () => false, recorded: false },
  { name: 'recorded elsewhere', check: () => true, recorded: true },
  { name: 'a throwing check', check: (): boolean => { throw new Error('check'); }, recorded: false },
] as const;

const ERRORS = [
  { name: 'an Error', make: (): unknown => new Error('render') },
  { name: 'a string', make: (): unknown => 'render' },
] as const;

function* cases() {
  for (const outcome of REPORTER_OUTCOMES) {
    for (const factory of FAILURE_FACTORIES) {
      for (const elsewhere of RECORDED_ELSEWHERE) {
        for (const error of ERRORS) yield { outcome, factory, elsewhere, error };
      }
    }
  }
}

function channelFor(outcome: (typeof REPORTER_OUTCOMES)[number], elsewhere: (typeof RECORDED_ELSEWHERE)[number]) {
  let reports = 0;
  const channel = createBrowserFailureChannel<Failure>({ isRecordedElsewhere: elsewhere.check });
  channel.setReporter(() => {
    reports += 1;
    return outcome.report();
  });
  return { channel, reports: () => reports };
}

describe('browser failure channel outcomes', () => {
  it('for every reporter, factory, recorded-elsewhere and error case, send resolves the documented upload', async () => {
    let count = 0;
    for (const { outcome, factory, elsewhere, error } of cases()) {
      count += 1;
      const { channel } = channelFor(outcome, elsewhere);
      const expected: BrowserFailureUpload = elsewhere.recorded ? 'recorded' : factory.upload ?? outcome.upload;
      await expect(channel.send(error.make(), factory.create), `${outcome.name}, ${factory.name}, ${elsewhere.name}, ${error.name}`)
        .resolves.toBe(expected);
    }
    expect(count).toBe(REPORTER_OUTCOMES.length * FAILURE_FACTORIES.length * RECORDED_ELSEWHERE.length * ERRORS.length);
  });

  it('for every case, capture accepts exactly what send uploads, and an error object is reported once', async () => {
    for (const { outcome, factory, elsewhere, error } of cases()) {
      const label = `${outcome.name}, ${factory.name}, ${elsewhere.name}, ${error.name}`;
      const sent = await channelFor(outcome, elsewhere).channel.send(error.make(), factory.create);
      const { channel, reports } = channelFor(outcome, elsewhere);
      const value = error.make();
      const captured = channel.capture(value, factory.create);
      const accepted = captured === undefined ? undefined : await captured;
      // A capture that reported nothing leaves `send` free to try again; one that did decides it.
      if (captured === undefined) expect(['recorded', 'unavailable', 'failed'], label).toContain(sent);
      else expect(accepted, label).toBe(sent === 'sent');
      if (captured !== undefined && typeof value === 'object') {
        const reportsBefore = reports();
        await expect(channel.send(value, factory.create), label).resolves.toBe(sent);
        expect(reports(), label).toBe(reportsBefore);
      }
    }
  });
});
