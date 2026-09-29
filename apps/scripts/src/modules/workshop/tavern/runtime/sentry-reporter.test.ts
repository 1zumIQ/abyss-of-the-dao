import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as BrowserSDK from '@sentry/browser';

type SentryEnvelope = Parameters<ReturnType<typeof BrowserSDK.makeFetchTransport>['send']>[0];

const sentry = vi.hoisted(() => ({
  options: null as Record<string, unknown> | null,
  captures: [] as Array<{ error: unknown; tags: Record<string, string> }>,
  moduleLoads: 0,
  initCount: 0,
  failInit: false,
  failCapture: false,
}));

vi.mock('./daoyuan-workshop-sentry.js', () => {
  sentry.moduleLoads += 1;
  return {
  BrowserClient: class {
    constructor(options: Record<string, unknown>) {
      sentry.options = options;
    }

    init() {
      sentry.initCount += 1;
      if (sentry.failInit) throw new Error('Sentry init failed');
    }
  },
  Scope: class {
    tags: Record<string, string> = {};

    setClient() {}

    setTag(key: string, value: string) {
      this.tags[key] = value;
    }

    captureException(error: unknown) {
      if (sentry.failCapture) throw new Error('Sentry capture failed');
      sentry.captures.push({ error, tags: this.tags });
    }
  },
  defaultStackParser: () => [],
  makeFetchTransport: () => undefined,
  linkedErrorsIntegration: () => ({ name: 'LinkedErrors' }),
  };
});

import {
  configureWorkshopTavernSentryReporter,
  reportWorkshopTavernErrorToSentry,
  setWorkshopTavernReportingConsent,
} from './sentry-reporter';
import { WORKSHOP_TAVERN_RUNTIME_KEY } from './contracts';

const dsn = 'https://browser@example.ingest.sentry.io/2';

async function capturedOnce(): Promise<void> {
  await vi.waitFor(() => expect(sentry.captures).toHaveLength(1));
}

afterEach(() => {
  configureWorkshopTavernSentryReporter(null);
  sentry.options = null;
  sentry.captures = [];
  sentry.moduleLoads = 0;
  sentry.initCount = 0;
  sentry.failInit = false;
  sentry.failCapture = false;
});

describe('Tavern Sentry reporter', () => {
  it('stays local until both current consent and a valid public DSN exist', async () => {
    const error = new Error('private Tavern text');
    reportWorkshopTavernErrorToSentry('prepared apply', error);
    configureWorkshopTavernSentryReporter('http://browser@example.ingest.sentry.io/2');
    setWorkshopTavernReportingConsent(true);
    reportWorkshopTavernErrorToSentry('prepared apply', error);
    await Promise.resolve();
    expect(sentry.initCount).toBe(0);
    expect(sentry.moduleLoads).toBe(0);
    expect(sentry.captures).toEqual([]);
  });

  it('captures the original Error through an isolated SDK client and sends only exception fields', async () => {
    const error = new TypeError('private Tavern text', { cause: new Error('private cause') });
    (error as TypeError & { privateData?: string }).privateData = 'must not send';
    configureWorkshopTavernSentryReporter(dsn);
    setWorkshopTavernReportingConsent(true);
    reportWorkshopTavernErrorToSentry('prepared apply', error, 'action_apply_1234');
    await capturedOnce();

    expect(sentry.captures[0]!.error).toBe(error);
    expect(sentry.initCount).toBe(1);
    expect(sentry.options?.integrations).toEqual([{ name: 'LinkedErrors' }]);
    expect(sentry.options).toMatchObject({
      sendDefaultPii: false,
      sendClientReports: false,
      maxBreadcrumbs: 0,
      tracePropagationTargets: [],
    });
    const beforeSend = sentry.options?.beforeSend as (
      event: unknown, hint: { attachments?: unknown[] },
    ) => unknown;
    const hint = { attachments: [{ data: 'private attachment' }] };
    const result = beforeSend({
      exception: {
        values: [
          { type: 'Error', value: 'private cause' },
          { type: 'TypeError', value: 'private Tavern text', stacktrace: {
            frames: [{ filename: 'local.js?token=private#fragment', lineno: 8, colno: 4, context_line: 'secret source' }],
          } },
        ],
      },
      tags: { ...sentry.captures[0]!.tags, privateTag: 'must not send' },
      user: { id: 'private user' },
      request: { url: 'https://private.example' },
      extra: { privateData: 'must not send' },
      contexts: { privateData: 'must not send' },
      breadcrumbs: [{ message: 'must not send' }],
    }, hint);
    expect(hint.attachments).toEqual([]);
    expect(result).toEqual({
      type: undefined,
      event_id: undefined,
      timestamp: undefined,
      platform: 'javascript',
      level: 'error',
      exception: { values: [
        { type: 'Error', value: 'private cause' },
        { type: 'TypeError', value: 'private Tavern text', stacktrace: {
          frames: [{ filename: 'local.js', function: undefined, lineno: 8, colno: 4, in_app: undefined }],
        } },
      ] },
      tags: { 'workshop.operation': 'prepared apply', 'workshop.action_id': 'action_apply_1234' },
    });
  });

  it('drops queued and processed events after revocation, including a later re-enable', async () => {
    configureWorkshopTavernSentryReporter(dsn);
    setWorkshopTavernReportingConsent(true);
    reportWorkshopTavernErrorToSentry('prepared apply', new Error('queued'));
    setWorkshopTavernReportingConsent(false);
    await Promise.resolve();
    await Promise.resolve();
    expect(sentry.captures).toEqual([]);

    setWorkshopTavernReportingConsent(true);
    reportWorkshopTavernErrorToSentry('prepared apply', new Error('new'));
    await capturedOnce();
    const beforeSend = sentry.options?.beforeSend as (
      event: unknown, hint: { attachments?: unknown[] },
    ) => unknown;
    const event = { exception: { values: [{ type: 'Error', value: 'new' }] }, tags: sentry.captures[0]!.tags };
    expect(beforeSend(event, {})).not.toBeNull();
    setWorkshopTavernReportingConsent(false);
    expect(beforeSend(event, {})).toBeNull();
    setWorkshopTavernReportingConsent(true);
    expect(beforeSend(event, {})).toBeNull();
  });

  it('classifies non-Errors without traversing their contents and ignores SDK failures', async () => {
    const nonError = new Proxy({}, {
      ownKeys: () => { throw new Error('must not inspect'); },
      get: () => { throw new Error('must not inspect'); },
      getPrototypeOf: () => { throw new Error('must not inspect'); },
    });
    configureWorkshopTavernSentryReporter(dsn);
    setWorkshopTavernReportingConsent(true);
    reportWorkshopTavernErrorToSentry('message handling', nonError);
    await capturedOnce();
    expect(sentry.captures[0]!.error).toMatchObject({ message: 'Tavern non-Error failure (object)' });

    sentry.failCapture = true;
    expect(() => reportWorkshopTavernErrorToSentry('message handling', new Error('failure'))).not.toThrow();
  });

  it('ignores SDK initialization failure', async () => {
    configureWorkshopTavernSentryReporter(dsn);
    setWorkshopTavernReportingConsent(true);
    sentry.failInit = true;
    expect(() => reportWorkshopTavernErrorToSentry('bootstrap', new Error('local'))).not.toThrow();
    await vi.waitFor(() => expect(sentry.initCount).toBe(1));
    expect(sentry.captures).toEqual([]);
  });

  it('shares only controller-gated captures with a separate bootstrap bundle and preserves foreign replacements', async () => {
    vi.resetModules();
    const bootstrap = await import('./sentry-reporter');
    bootstrap.reportWorkshopTavernErrorToSentry('bootstrap', new Error('no controller'));
    expect(sentry.captures).toEqual([]);

    vi.resetModules();
    const controller = await import('./sentry-reporter');
    const key = Symbol.for('daoyuan.workshop.tavern.sentry-reporter.v1');
    const originalRuntime = Reflect.get(globalThis, WORKSHOP_TAVERN_RUNTIME_KEY);
    try {
      Reflect.set(globalThis, WORKSHOP_TAVERN_RUNTIME_KEY, {});
      controller.configureWorkshopTavernSentryReporter(dsn);
      const error = new Error('original bootstrap failure');
      bootstrap.reportWorkshopTavernErrorToSentry('bootstrap', error);
      expect(sentry.captures).toEqual([]);

      controller.setWorkshopTavernReportingConsent(true);
      bootstrap.reportWorkshopTavernErrorToSentry('bootstrap', error);
      await capturedOnce();
      expect(sentry.captures[0]!.error).toBe(error);

      controller.setWorkshopTavernReportingConsent(false);
      bootstrap.reportWorkshopTavernErrorToSentry('bootstrap', new Error('revoked'));
      expect(sentry.captures).toHaveLength(1);

      const foreign = vi.fn();
      Reflect.set(globalThis, key, foreign);
      controller.removeWorkshopTavernSentryBridge();
      expect(Reflect.get(globalThis, key)).toBe(foreign);
    } finally {
      controller.configureWorkshopTavernSentryReporter(null);
      Reflect.deleteProperty(globalThis, key);
      if (originalRuntime === undefined) {
        Reflect.deleteProperty(globalThis, WORKSHOP_TAVERN_RUNTIME_KEY);
      } else {
        Reflect.set(globalThis, WORKSHOP_TAVERN_RUNTIME_KEY, originalRuntime);
      }
    }
  });

  it('blocks SDK internal bypass events and stale approved envelopes at the transport', async () => {
    const sent: SentryEnvelope[] = [];
    const clientHolder: { current: BrowserSDK.BrowserClient | null } = { current: null };
    vi.doMock('./daoyuan-workshop-sentry.js', async () => {
      const actual = await vi.importActual<typeof import('@sentry/browser')>('@sentry/browser');
      return {
        BrowserClient: class extends actual.BrowserClient {
          constructor(options: ConstructorParameters<typeof actual.BrowserClient>[0]) {
            super(options);
            clientHolder.current = this;
          }
        },
        Scope: actual.Scope,
        defaultStackParser: actual.defaultStackParser,
        linkedErrorsIntegration: actual.linkedErrorsIntegration,
        makeFetchTransport: () => ({
          send: (envelope: SentryEnvelope) => {
            sent.push(envelope);
            return Promise.resolve({ statusCode: 200 });
          },
          flush: () => Promise.resolve(true),
        }),
      };
    });
    vi.resetModules();
    const reporter = await import('./sentry-reporter');
    try {
      reporter.configureWorkshopTavernSentryReporter(dsn);
      reporter.setWorkshopTavernReportingConsent(true);
      reporter.reportWorkshopTavernErrorToSentry('prepared apply', new Error('approved error'));
      await vi.waitFor(() => expect(sent).toHaveLength(1));
      const client = clientHolder.current;
      if (client === null) throw new Error('Expected initialized Sentry client');
      const approvedEnvelope = sent[0]!;
      expect(approvedEnvelope[1].map(([header]) => header.type)).toEqual(['event']);

      const actual = await vi.importActual<typeof import('@sentry/browser')>('@sentry/browser');
      const scope = new actual.Scope();
      scope.setClient(client);
      scope.setUser({ id: 'private user' });
      scope.addAttachment({ filename: 'private.txt', data: 'private attachment' });
      const transportSend = vi.spyOn(client.getTransport()!, 'send');
      scope.captureException(new Error('internal error'), { data: { __sentry__: true } });
      await client.flush(1_000);
      expect(transportSend).toHaveBeenCalledTimes(1);
      expect(transportSend.mock.calls[0]![0][1].some(([header]) => header.type === 'attachment'))
        .toBe(true);
      expect(sent).toHaveLength(1);

      reporter.setWorkshopTavernReportingConsent(false);
      await client.getTransport()!.send(approvedEnvelope);
      expect(sent).toHaveLength(1);
      reporter.setWorkshopTavernReportingConsent(true);
      await client.getTransport()!.send(approvedEnvelope);
      expect(sent).toHaveLength(1);

      const withAttachment = [approvedEnvelope[0], [
        ...approvedEnvelope[1],
        [{ type: 'attachment', length: 7, filename: 'private.txt' }, 'private'],
      ]] as unknown as SentryEnvelope;
      await client.getTransport()!.send(withAttachment);
      expect(sent).toHaveLength(1);
    } finally {
      reporter.removeWorkshopTavernSentryBridge();
      reporter.configureWorkshopTavernSentryReporter(null);
      vi.doUnmock('./daoyuan-workshop-sentry.js');
      vi.resetModules();
    }
  });
});
