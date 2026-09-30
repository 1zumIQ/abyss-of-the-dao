import * as Sentry from '@sentry/browser';

export type SentryEnvelope = Parameters<ReturnType<typeof Sentry.makeFetchTransport>['send']>[0];
export type SentryDelivery = {
  envelopes: SentryEnvelope[];
  client: Sentry.BrowserClient | null;
};

/** Use the real SDK while keeping every outgoing envelope in this test process. */
export function createSentrySdkFixture(delivery: SentryDelivery) {
  return {
    ...Sentry,
    BrowserClient: class extends Sentry.BrowserClient {
      constructor(options: ConstructorParameters<typeof Sentry.BrowserClient>[0]) {
        super(options);
        delivery.client = this;
      }
    },
    makeFetchTransport: () => ({
      send: (envelope: SentryEnvelope) => {
        delivery.envelopes.push(envelope);
        return Promise.resolve({ statusCode: 200 });
      },
      flush: () => Promise.resolve(true),
    }),
  };
}

export function sentSentryEvent(envelope: SentryEnvelope): Sentry.ErrorEvent {
  const item = envelope[1].find(([header]) => header.type === 'event');
  if (item === undefined) throw new Error('Expected an outgoing error event');
  return item[1] as Sentry.ErrorEvent;
}
