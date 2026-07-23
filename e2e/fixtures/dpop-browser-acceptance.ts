import {
  createBrowserAuthFacade,
  type BrowserAuthLoginResult,
} from '@daoyuan/auth/browser';
import {
  EXTERNAL_AUTH_HOST_SOURCE,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  decodeExternalAuthOpenRequest,
  encodeExternalAuthHostCapability,
} from '@daoyuan/auth/contracts';

export type DpopBrowserAcceptanceResult = Readonly<{
  openedUrl: string;
  persistedValues: string[];
  resourceStatus: number;
}>;

declare global {
  interface Window {
    runDpopBrowserAcceptance?: () => Promise<DpopBrowserAcceptanceResult>;
  }
}

function storageValues(storage: Storage): string[] {
  const values: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key === null) continue;
    const value = storage.getItem(key);
    if (value !== null) values.push(value);
  }
  return values;
}

async function runDpopBrowserAcceptance(): Promise<DpopBrowserAcceptanceResult> {
  const facade = createBrowserAuthFacade({ surface: 'wiki-iframe' });
  const bridgeId = 'b'.repeat(32);
  let resolveOpened: ((href: string) => void) | undefined;
  const opened = new Promise<string>((resolve) => {
    resolveOpened = resolve;
  });
  const onMessage = (event: MessageEvent<unknown>) => {
    const request = decodeExternalAuthOpenRequest(event.data);
    if (
      event.source === window
      && event.origin === location.origin
      && request?.bridgeId === bridgeId
    ) resolveOpened?.(request.href);
  };
  window.addEventListener('message', onMessage);

  let unsubscribe: () => void = () => undefined;
  const result = new Promise<BrowserAuthLoginResult>((resolve) => {
    unsubscribe = facade.subscribeLoginResults(resolve);
  });
  facade.start();
  window.postMessage(encodeExternalAuthHostCapability({
    source: EXTERNAL_AUTH_HOST_SOURCE,
    type: 'external-auth-capability',
    bridgeId,
  }), location.origin);
  await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
  facade.startConsumerLogin(WIKI_APPLAUSE_CONSUMER_POLICY_ID);

  try {
    const [settled, openedUrl] = await Promise.all([result, opened]);
    if (settled.kind !== 'authorized') {
      throw new Error(`DPoP browser acceptance failed: ${settled.kind}`);
    }
    const resource = await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota?characterId=2',
    );
    return {
      openedUrl,
      persistedValues: [
        ...storageValues(localStorage),
        ...storageValues(sessionStorage),
      ],
      resourceStatus: resource.status,
    };
  } finally {
    unsubscribe();
    window.removeEventListener('message', onMessage);
    facade.stop();
  }
}

window.runDpopBrowserAcceptance = runDpopBrowserAcceptance;
