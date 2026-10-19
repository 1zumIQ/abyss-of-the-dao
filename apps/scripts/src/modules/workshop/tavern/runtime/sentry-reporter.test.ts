import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserClient, Scope } from '@sentry/browser';

import { WORKSHOP_TAVERN_RUNTIME_KEY } from './contracts';
import { sentSentryEvent, type SentryDelivery, type SentryEnvelope } from './__fixtures__/sentry-delivery';

const delivery: SentryDelivery = { envelopes: [], client: null };
const dsn = 'https://browser@example.ingest.sentry.io/2';
const registration = { channel: 'preview', releaseId: '20261019000000-a1b2c3d' } as const;
let sdkRequested = false;
let reporter: typeof import('./sentry-reporter');

function sentMessages(): string[] {
  return delivery.envelopes.flatMap(envelope => (
    sentSentryEvent(envelope).exception?.values?.map(({ value }) => value ?? '') ?? []
  ));
}

async function waitForMessages(messages: string[]): Promise<BrowserClient> {
  await vi.waitFor(() => expect(sentMessages()).toEqual(messages));
  return delivery.client!;
}

beforeEach(async () => {
  vi.resetModules();
  delivery.envelopes = [];
  delivery.client = null;
  sdkRequested = false;
  vi.doMock('./daoyuan-workshop-sentry.js', async () => {
    sdkRequested = true;
    const { createSentrySdkFixture } = await import('./__fixtures__/sentry-delivery');
    return createSentrySdkFixture(delivery);
  });
  reporter = await import('./sentry-reporter');
});

afterEach(async () => {
  reporter.removeWorkshopTavernSentryBridge();
  reporter.configureWorkshopTavernSentryReporter(null, registration);
  await delivery.client?.close(1_000);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.doUnmock('./daoyuan-workshop-sentry.js');
});

describe('Tavern Sentry reporter', () => {
  it.each([
    { label: 'missing DSN', configuredDsn: null, consent: true },
    { label: 'invalid DSN', configuredDsn: 'http://browser@example.ingest.sentry.io/2', consent: true },
    { label: 'no consent', configuredDsn: dsn, consent: false },
  ])('keeps failures local with $label', async ({ configuredDsn, consent }) => {
    reporter.configureWorkshopTavernSentryReporter(configuredDsn, registration);
    reporter.setWorkshopTavernReportingConsent(consent);
    reporter.reportWorkshopTavernErrorToSentry('prepared apply', new Error('blocked'));
    await vi.dynamicImportSettled();
    expect(sdkRequested).toBe(false);

    reporter.configureWorkshopTavernSentryReporter(dsn, registration);
    reporter.setWorkshopTavernReportingConsent(true);
    reporter.reportWorkshopTavernErrorToSentry('prepared apply', new Error('approved'));
    await waitForMessages(['approved']);
  });

  it.each(['preview', 'prod'] as const)('delivers %s errors with complete SDK diagnostics and consented attachments', async (channel) => {
    reporter.configureWorkshopTavernSentryReporter(dsn, { ...registration, channel });
    reporter.setWorkshopTavernReportingConsent(true);
    reporter.reportWorkshopTavernErrorToSentry('prepared apply', new Error('initialize'));
    const client = await waitForMessages(['initialize']);
    delivery.envelopes = [];
    const privateData = 'unrelated private data';
    client.addEventProcessor((event, hint) => {
      hint.attachments = [{ filename: 'private.txt', data: privateData }];
      return {
        ...event,
        environment: privateData,
        release: privateData,
        user: { id: privateData },
        request: { url: privateData },
        extra: { privateData },
        contexts: { ...event.contexts, private: { privateData } },
        breadcrumbs: [{ message: privateData }],
        debug_meta: { images: [
          { type: 'sourcemap', code_file: 'https://tavern.example/apply.js?secret=1', debug_id: '991dbb35-9e62-4273-8238-55d9c683bd44' },
          { type: 'sourcemap', code_file: privateData, debug_id: '991dbb35-9e62-4273-8238-55d9c683bd44' },
        ] },
        tags: { ...event.tags, private: privateData },
        exception: { values: event.exception?.values?.map(value => ({
          ...value,
          stacktrace: { frames: value.stacktrace?.frames?.map(frame => ({
            ...frame, context_line: privateData, vars: { privateData },
          })) },
        })) },
      };
    });
    const cause = new Error('private cause');
    cause.stack = 'Error: private cause\n    at readWorldbook (https://tavern.example/cause.js?secret=1:8:4)';
    const input = { entry: { content: 'Only the failing worldbook entry', enabled: true } };
    const diagnostic = { field: 'worldbook-entry', reason: 'schema-invalid' };
    const error = Object.assign(new TypeError('private Tavern text', { cause }), { input, diagnostic });
    error.stack = 'TypeError: private Tavern text\n    at apply (https://tavern.example/apply.js?secret=1:12:3)';

    reporter.reportWorkshopTavernErrorToSentry('prepared apply', error, 'action_apply_1234');
    await vi.waitFor(() => expect(delivery.envelopes).toHaveLength(1));
    const event = sentSentryEvent(delivery.envelopes[0]!);
    expect(event.exception?.values).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'Error', value: cause.message }),
      expect.objectContaining({ type: 'TypeError', value: error.message, stacktrace: {
        frames: expect.arrayContaining([expect.objectContaining({
          filename: 'https://tavern.example/apply.js?secret=1', lineno: 12, colno: 3,
        })]),
      } }),
    ]));
    expect(event).toMatchObject({
      environment: channel === 'prod' ? 'production' : 'preview',
      release: registration.releaseId,
    });
    expect(event.tags).toMatchObject({
      'workshop.operation': 'prepared apply', 'workshop.action_id': 'action_apply_1234',
    });
    expect(JSON.stringify(event)).toContain(privateData);
    expect(event.contexts?.TypeError).toMatchObject({ input, diagnostic });
    expect(event.debug_meta?.images).toEqual([
      { type: 'sourcemap', code_file: 'https://tavern.example/apply.js?secret=1', debug_id: '991dbb35-9e62-4273-8238-55d9c683bd44' },
      { type: 'sourcemap', code_file: privateData, debug_id: '991dbb35-9e62-4273-8238-55d9c683bd44' },
    ]);
    for (const field of ['user', 'request', 'extra', 'contexts', 'breadcrumbs']) {
      expect(event).toHaveProperty(field);
    }
    expect(delivery.envelopes[0]![1].map(([header]) => header.type)).toEqual(['event', 'attachment']);
  });

  it('drops pending and approved events across revocation and re-enable', async () => {
    reporter.configureWorkshopTavernSentryReporter(dsn, registration);
    reporter.setWorkshopTavernReportingConsent(true);
    reporter.reportWorkshopTavernErrorToSentry('prepared apply', new Error('queued before revocation'));
    reporter.setWorkshopTavernReportingConsent(false);
    reporter.setWorkshopTavernReportingConsent(true);
    reporter.reportWorkshopTavernErrorToSentry('prepared apply', new Error('current consent'));
    const client = await waitForMessages(['current consent']);
    const approvedEnvelope = delivery.envelopes[0]!;

    reporter.setWorkshopTavernReportingConsent(false);
    await client.getTransport()!.send(approvedEnvelope);
    reporter.setWorkshopTavernReportingConsent(true);
    await client.getTransport()!.send(approvedEnvelope);
    reporter.reportWorkshopTavernErrorToSentry('prepared apply', new Error('renewed consent'));
    await waitForMessages(['current consent', 'renewed consent']);
  });

  it('captures thrown object details and reads real host version APIs', async () => {
    vi.stubGlobal('TavernHelper', {
      getTavernVersion: () => '1.16.0',
      getTavernHelperVersion: () => '4.2.1',
    });
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (Linux; Android 15; Pixel 9 Build/AP3A; wv) AppleWebKit/537.36 Version/4.0 Chrome/149.0.7827.10 Mobile Safari/537.36',
    );
    reporter.configureWorkshopTavernSentryReporter(dsn, registration);
    reporter.setWorkshopTavernReportingConsent(true);
    reporter.reportWorkshopTavernErrorToSentry('message handling', {
      code: 'invalid-regex', input: { findRegex: '[', replaceString: 'related snippet' },
    });
    await vi.waitFor(() => expect(delivery.envelopes).toHaveLength(1));
    const event = sentSentryEvent(delivery.envelopes[0]!);
    expect(JSON.stringify(event)).toContain('related snippet');
    expect(event.contexts?.tavern).toMatchObject({ sillyTavernVersion: '1.16.0', jsSlashRunnerVersion: '4.2.1' });
    expect(event.contexts?.client).toMatchObject({ webview: 'Android WebView', webviewVersion: '149.0.7827.10' });
  });

  it.each(['init', 'captureException'] as const)('contains SDK %s failures and permits a later report', async (method) => {
    vi.spyOn(BrowserClient.prototype, method).mockImplementationOnce(() => {
      throw new Error('SDK unavailable');
    });
    reporter.configureWorkshopTavernSentryReporter(dsn, registration);
    reporter.setWorkshopTavernReportingConsent(true);
    expect(() => reporter.reportWorkshopTavernErrorToSentry('bootstrap', new Error('failed capture')))
      .not.toThrow();
    await vi.dynamicImportSettled();
    await delivery.client!.flush(1_000);

    reporter.reportWorkshopTavernErrorToSentry('bootstrap', new Error('recovered'));
    await waitForMessages(['recovered']);
  });

  it('keeps bootstrap delivery owned by the current controller during bundle replacement', async () => {
    const bootstrap = reporter;
    const originalRuntime = Reflect.get(globalThis, WORKSHOP_TAVERN_RUNTIME_KEY);
    let previous: typeof reporter | undefined;
    let current: typeof reporter | undefined;
    let previousClient: BrowserClient | undefined;
    try {
      bootstrap.reportWorkshopTavernErrorToSentry('bootstrap', new Error('without a controller'));
      Reflect.set(globalThis, WORKSHOP_TAVERN_RUNTIME_KEY, {});
      vi.resetModules();
      previous = await import('./sentry-reporter');
      previous.configureWorkshopTavernSentryReporter(dsn, registration);
      bootstrap.reportWorkshopTavernErrorToSentry('bootstrap', new Error('without consent'));
      previous.setWorkshopTavernReportingConsent(true);
      bootstrap.reportWorkshopTavernErrorToSentry('bootstrap', new Error('previous controller'));
      previousClient = await waitForMessages(['previous controller']);

      vi.resetModules();
      current = await import('./sentry-reporter');
      current.configureWorkshopTavernSentryReporter(dsn, registration);
      current.setWorkshopTavernReportingConsent(true);
      previous.removeWorkshopTavernSentryBridge();
      bootstrap.reportWorkshopTavernErrorToSentry('bootstrap', new Error('current controller'));
      await waitForMessages(['previous controller', 'current controller']);
      current.setWorkshopTavernReportingConsent(false);
      bootstrap.reportWorkshopTavernErrorToSentry('bootstrap', new Error('revoked'));
      current.setWorkshopTavernReportingConsent(true);
      bootstrap.reportWorkshopTavernErrorToSentry('bootstrap', new Error('renewed controller consent'));
      await waitForMessages(['previous controller', 'current controller', 'renewed controller consent']);
    } finally {
      previous?.configureWorkshopTavernSentryReporter(null, registration);
      current?.configureWorkshopTavernSentryReporter(null, registration);
      await previousClient?.close(1_000);
      if (originalRuntime === undefined) Reflect.deleteProperty(globalThis, WORKSHOP_TAVERN_RUNTIME_KEY);
      else Reflect.set(globalThis, WORKSHOP_TAVERN_RUNTIME_KEY, originalRuntime);
    }
  });

  it('blocks SDK internal bypass events and replayed envelopes', async () => {
    reporter.configureWorkshopTavernSentryReporter(dsn, registration);
    reporter.setWorkshopTavernReportingConsent(true);
    reporter.reportWorkshopTavernErrorToSentry('prepared apply', new Error('approved'));
    const client = await waitForMessages(['approved']);
    const scope = new Scope();
    scope.setClient(client);
    scope.setUser({ id: 'private user' });
    scope.addAttachment({ filename: 'private.txt', data: 'private attachment' });
    scope.captureException(new Error('internal error'), { data: { __sentry__: true } });
    await client.flush(1_000);

    const approvedEnvelope = delivery.envelopes[0]!;
    await client.getTransport()!.send([approvedEnvelope[0], [
      ...approvedEnvelope[1],
      [{ type: 'attachment', length: 7, filename: 'private.txt' }, 'private'],
    ]] as SentryEnvelope);
    expect(sentMessages()).toEqual(['approved']);
  });
});
