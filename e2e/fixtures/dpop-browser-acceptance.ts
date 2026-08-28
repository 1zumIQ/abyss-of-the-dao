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
  generation: string;
  keyExtractable: boolean;
}>;

export type DpopBrowserRestoreStartResult = Readonly<{
  authorizationCount: number;
  broadcastChannelUnavailable: boolean;
  generation: string;
  keyExtractable: boolean;
  restoredSignatureValid: boolean;
}>;

export type DpopBrowserRestoreFinishResult = Readonly<{
  operationGeneration: string;
  resourceStatus: number;
  authorizationCountAfterFocus: number;
  repairedSchemaVersion: 2;
}>;

declare global {
  interface Window {
    runDpopBrowserAcceptance?: () => Promise<DpopBrowserAcceptanceResult>;
    startDpopBrowserRestoreAcceptance?: () => Promise<DpopBrowserRestoreStartResult>;
    finishDpopBrowserRestoreAcceptance?: () => Promise<DpopBrowserRestoreFinishResult>;
  }
}

type StoredDpopState = Readonly<{
  schemaVersion: 2;
  generation: string;
  credential: null | Readonly<{
    privateKey: CryptoKey;
    publicJwk: JsonWebKey;
    grant: string;
  }>;
}>;

const DPOP_DATABASE_NAME = 'daoyuan-auth-dpop';
const DPOP_STATE_STORE_NAME = 'state';
const DPOP_ACTIVE_STATE_KEY = 'active';

let restoredFacade: ReturnType<typeof createBrowserAuthFacade> | undefined;

function requestResult<Value>(request: IDBRequest<Value>): Promise<Value> {
  return new Promise((resolve, reject) => {
    request.addEventListener('success', () => resolve(request.result), { once: true });
    request.addEventListener('error', () => reject(
      new Error('DPoP browser fixture request failed'),
    ), { once: true });
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.addEventListener('complete', () => resolve(), { once: true });
    transaction.addEventListener('abort', () => reject(
      new Error('DPoP browser fixture transaction aborted'),
    ), { once: true });
    transaction.addEventListener('error', () => reject(
      new Error('DPoP browser fixture transaction failed'),
    ), { once: true });
  });
}

function openDpopDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DPOP_DATABASE_NAME, 1);
    request.addEventListener('success', () => resolve(request.result), { once: true });
    request.addEventListener('error', () => reject(
      new Error('DPoP browser fixture database open failed'),
    ), { once: true });
  });
}

function isStoredDpopState(value: unknown): value is StoredDpopState {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (
    record.schemaVersion !== 2
    || typeof record.generation !== 'string'
    || !('credential' in record)
  ) return false;
  if (record.credential === null) return true;
  if (
    typeof record.credential !== 'object'
    || Array.isArray(record.credential)
  ) return false;
  const credential = record.credential as Record<string, unknown>;
  return credential.privateKey instanceof CryptoKey
    && typeof credential.publicJwk === 'object'
    && credential.publicJwk !== null
    && typeof credential.grant === 'string';
}

async function readActiveState(): Promise<StoredDpopState> {
  const database = await openDpopDatabase();
  const transaction = database.transaction(DPOP_STATE_STORE_NAME, 'readonly');
  const done = transactionDone(transaction);
  const value: unknown = await requestResult(
    transaction.objectStore(DPOP_STATE_STORE_NAME).get(DPOP_ACTIVE_STATE_KEY),
  );
  await done;
  database.close();
  if (!isStoredDpopState(value)) throw new Error('Expected a valid active DPoP state.');
  return value;
}

async function writeRawActiveState(state: unknown): Promise<void> {
  const database = await openDpopDatabase();
  const transaction = database.transaction(DPOP_STATE_STORE_NAME, 'readwrite');
  const done = transactionDone(transaction);
  transaction.objectStore(DPOP_STATE_STORE_NAME).put(state, DPOP_ACTIVE_STATE_KEY);
  await done;
  database.close();
}

function writeActiveState(state: StoredDpopState): Promise<void> {
  return writeRawActiveState(state);
}

async function waitFor(
  condition: () => boolean,
  timeoutMs = 3_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() >= deadline) throw new Error('Browser acceptance condition timed out.');
    await new Promise<void>((resolve) => window.setTimeout(resolve, 10));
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
      throw new Error(`DPoP browser acceptance failed: ${JSON.stringify(settled)}`);
    }
    const resource = await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota?characterId=2',
    );
    const state = await readActiveState();
    if (!state.credential) throw new Error('Expected the DPoP credential to persist.');
    return {
      openedUrl,
      persistedValues: [
        ...storageValues(localStorage),
        ...storageValues(sessionStorage),
      ],
      resourceStatus: resource.status,
      generation: state.generation,
      keyExtractable: state.credential.privateKey.extractable,
    };
  } finally {
    unsubscribe();
    window.removeEventListener('message', onMessage);
    facade.stop();
  }
}

window.runDpopBrowserAcceptance = runDpopBrowserAcceptance;

async function startDpopBrowserRestoreAcceptance(): Promise<DpopBrowserRestoreStartResult> {
  restoredFacade?.stop();
  restoredFacade = createBrowserAuthFacade({ surface: 'wiki-iframe' });
  restoredFacade.start();
  await waitFor(() => (
    (restoredFacade?.getSnapshot().consumerAuthorizations.length ?? 0) > 0
  ));

  const state = await readActiveState();
  if (!state.credential) throw new Error('Expected a restored DPoP credential.');
  const message = new TextEncoder().encode('dpop-browser-restart-signature');
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    state.credential.privateKey,
    message,
  );
  const publicKey = await crypto.subtle.importKey(
    'jwk',
    state.credential.publicJwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify'],
  );
  const restoredSignatureValid = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    publicKey,
    signature,
    message,
  );
  return {
    authorizationCount: restoredFacade.getSnapshot().consumerAuthorizations.length,
    broadcastChannelUnavailable: typeof BroadcastChannel !== 'function',
    generation: state.generation,
    keyExtractable: state.credential.privateKey.extractable,
    restoredSignatureValid,
  };
}

async function finishDpopBrowserRestoreAcceptance(): Promise<DpopBrowserRestoreFinishResult> {
  if (!restoredFacade) throw new Error('Restore acceptance was not started.');
  const current = await readActiveState();
  if (!current.credential) throw new Error('Expected a restored DPoP credential.');
  const operationGeneration = crypto.randomUUID();
  await writeActiveState({
    ...current,
    generation: operationGeneration,
  });
  const resource = await restoredFacade.fetchConsumer(
    WIKI_APPLAUSE_CONSUMER_POLICY_ID,
    '/api/v1/characters/applause/quota?characterId=2',
  );
  if (
    restoredFacade.getSnapshot().consumerAuthorizations[0]?.authorizationId
    !== operationGeneration
  ) throw new Error('Operation did not re-read the active DPoP generation.');

  await writeRawActiveState({
    schemaVersion: 1,
    generation: crypto.randomUUID(),
    credential: null,
  });
  window.dispatchEvent(new Event('focus'));
  await waitFor(() => (
    restoredFacade?.getSnapshot().consumerAuthorizations.length === 0
  ));
  const repaired = await readActiveState();
  if (repaired.credential !== null) {
    throw new Error('Expected the legacy DPoP record to be cleared.');
  }
  const result = {
    operationGeneration,
    resourceStatus: resource.status,
    authorizationCountAfterFocus:
      restoredFacade.getSnapshot().consumerAuthorizations.length,
    repairedSchemaVersion: repaired.schemaVersion,
  };
  restoredFacade.stop();
  restoredFacade = undefined;
  return result;
}

window.startDpopBrowserRestoreAcceptance = startDpopBrowserRestoreAcceptance;
window.finishDpopBrowserRestoreAcceptance = finishDpopBrowserRestoreAcceptance;
