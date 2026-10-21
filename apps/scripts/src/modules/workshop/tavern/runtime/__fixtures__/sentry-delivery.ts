import * as Sentry from '@sentry/browser';
import { createTransport, parseEnvelope } from '@sentry/core';
import { linkedErrorDataIntegration } from '@daoyuan/monitoring/sentry-error-data';

export type SentryEnvelope = Parameters<ReturnType<typeof Sentry.makeFetchTransport>['send']>[0];
export type SentryDelivery = {
  envelopes: SentryEnvelope[];
  client: Sentry.BrowserClient | null;
};

/** Use the real SDK while keeping every outgoing envelope in this test process. */
export function createSentrySdkFixture(delivery: SentryDelivery) {
  return {
    ...Sentry,
    linkedErrorDataIntegration,
    BrowserClient: class extends Sentry.BrowserClient {
      constructor(options: ConstructorParameters<typeof Sentry.BrowserClient>[0]) {
        super(options);
        delivery.client = this;
      }
    },
    makeFetchTransport: (options: Parameters<typeof Sentry.makeFetchTransport>[0]) => createTransport(options, async request => {
      delivery.envelopes.push(parseEnvelope(request.body));
      return { statusCode: 200 };
    }),
  };
}

export function sentSentryEvent(envelope: SentryEnvelope): Sentry.ErrorEvent {
  const item = envelope[1].find(([header]) => header.type === 'event');
  if (item === undefined) throw new Error('Expected an outgoing error event');
  return item[1] as Sentry.ErrorEvent;
}
