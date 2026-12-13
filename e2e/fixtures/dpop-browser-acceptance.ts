import {
  createBrowserAuthFacade,
  getAuthMessage,
  isBrowserAuthLoginPending,
  type BrowserAuthLoginResult,
} from '@daoyuan/auth/browser';
import {
  EXTERNAL_AUTH_HOST_SOURCE,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  decodeExternalAuthOpenRequest,
  encodeExternalAuthHostCapability,
} from '@daoyuan/auth/contracts';
import { hasNativeSubtleCrypto } from '@daoyuan/crypto/native';
import { signP256, verifyP256 } from '@daoyuan/crypto/p256';
import { runPromise } from '@daoyuan/effect-kit/run';

export type DpopBrowserScenario = 'wiki' | 'workshop';

const scenarios = {
  wiki: {
    surface: 'wiki-iframe',
    policyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
    resource: '/api/v1/characters/applause/quota?characterId=2',
  },
  workshop: {
    surface: 'workshop-tavern-iframe',
    policyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
    resource: '/workshop/api/registry/packages/browser-fixture/releases/v1/artifact',
  },
} as const;

type DpopBrowserAcceptanceResult = Readonly<{
  openedUrl: string;
  fullSessionAuthenticated: boolean;
  persistedValues: string[];
  resourceStatus: number;
  generation: string;
  keyExtractable: boolean;
}>;

type DpopBrowserRestoreStartResult = Readonly<{
  authorizationCount: number;
  fullSessionAuthenticated: boolean;
  broadcastChannelUnavailable: boolean;
  generation: string;
  keyExtractable: boolean;
  restoredSignatureValid: boolean;
}>;

type DpopBrowserRestoreFinishResult = Readonly<{
  operationGeneration: string;
  resourceStatus: number;
  authorizationCountAfterCleanup: number;
  storedSchemaVersion: 2 | 3;
  fullSessionAuthenticated: boolean;
  resourceStatusAfterLogout?: number;
  credentialCleared?: boolean;
}>;

declare global {
  interface Window {
    runDpopBrowserAcceptance?: (scenario?: DpopBrowserScenario) => Promise<DpopBrowserAcceptanceResult>;
    startDpopBrowserRestoreAcceptance?: (scenario?: DpopBrowserScenario) => Promise<DpopBrowserRestoreStartResult>;
    finishDpopBrowserRestoreAcceptance?: () => Promise<DpopBrowserRestoreFinishResult>;
    readEmbeddedDpopEvidence?: () => Promise<Readonly<{
      embedded: boolean;
      broadcastChannelUnavailable: boolean;
      fullSessionAuthenticated: boolean;
      authorizationCount: number;
      loginResult: BrowserAuthLoginResult | undefined;
      generation: string;
      credentialPresent: boolean;
      keyExtractable: boolean | null;
      persistedValues: string[];
      secureContext: boolean;
      nativeSubtle: boolean;
      storedSchemaVersion: 2 | 3;
      keyKind: 'native' | 'fallback' | null;
      fallbackSeedInWebStorageOrUrl: boolean;
    }>>;
  }
}

type StoredDpopCredential = Readonly<{
  publicJwk: JsonWebKey;
  grant: string;
}> & (Readonly<{ privateKey: CryptoKey }> | Readonly<{ privateKeySeed: Uint8Array }>);

type StoredDpopState = Readonly<{
  schemaVersion: 2 | 3;
  generation: string;
  credential: null | StoredDpopCredential;
}>;

const DPOP_DATABASE_NAME = 'daoyuan-auth-dpop';
const DPOP_STATE_STORE_NAME = 'state';
const DPOP_ACTIVE_STATE_KEY = 'active';

let restoredScenario: DpopBrowserScenario = 'wiki';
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
    (record.schemaVersion !== 2 && record.schemaVersion !== 3)
    || typeof record.generation !== 'string'
    || !('credential' in record)
  ) return false;
  if (record.credential === null) return true;
  if (
    typeof record.credential !== 'object'
    || Array.isArray(record.credential)
  ) return false;
  const credential = record.credential as Record<string, unknown>;
  // `CryptoKey` is not defined in a nonsecure context.
  return (credential.privateKeySeed instanceof Uint8Array || credential.privateKey instanceof CryptoKey)
    && typeof credential.publicJwk === 'object'
    && credential.publicJwk !== null
    && typeof credential.grant === 'string';
}

function nativeCredential(state: StoredDpopState) {
  if (!state.credential || !('privateKey' in state.credential)) {
    throw new Error('Expected a native DPoP credential.');
  }
  return state.credential;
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

async function runDpopBrowserAcceptance(
  scenario: DpopBrowserScenario = 'wiki',
): Promise<DpopBrowserAcceptanceResult> {
  const config = scenarios[scenario];
  const facade = createBrowserAuthFacade({ surface: config.surface });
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
  facade.startLogin('prompt', { consumerPolicyId: config.policyId });

  try {
    const [settled, openedUrl] = await Promise.all([result, opened]);
    if (settled.kind !== 'authorized') {
      throw new Error(`DPoP browser acceptance failed: ${JSON.stringify(settled)}`);
    }
    const resource = await facade.fetchConsumer(
      config.policyId,
      config.resource,
    );
    const state = await readActiveState();
    if (!state.credential) throw new Error('Expected the DPoP credential to persist.');
    return {
      openedUrl,
      fullSessionAuthenticated: facade.getSnapshot().session !== undefined,
      persistedValues: [
        ...storageValues(localStorage),
        ...storageValues(sessionStorage),
      ],
      resourceStatus: resource.status,
      generation: state.generation,
      keyExtractable: nativeCredential(state).privateKey.extractable,
    };
  } finally {
    unsubscribe();
    window.removeEventListener('message', onMessage);
    facade.stop();
  }
}

window.runDpopBrowserAcceptance = runDpopBrowserAcceptance;

async function startDpopBrowserRestoreAcceptance(
  scenario: DpopBrowserScenario = 'wiki',
): Promise<DpopBrowserRestoreStartResult> {
  restoredFacade?.stop();
  restoredScenario = scenario;
  restoredFacade = createBrowserAuthFacade({ surface: scenarios[scenario].surface });
  restoredFacade.start();
  await waitFor(() => (
    (restoredFacade?.getSnapshot().consumerAuthorizations.length ?? 0) > 0
  ));

  const state = await readActiveState();
  if (!state.credential) throw new Error('Expected a restored DPoP credential.');
  const message = new TextEncoder().encode('dpop-browser-restart-signature');
  const credential = nativeCredential(state);
  const signature = await runPromise(signP256(credential.privateKey, message));
  const restoredSignatureValid = await runPromise(verifyP256(credential.publicJwk, signature, message));
  return {
    authorizationCount: restoredFacade.getSnapshot().consumerAuthorizations.length,
    fullSessionAuthenticated: restoredFacade.getSnapshot().session !== undefined,
    broadcastChannelUnavailable: typeof BroadcastChannel !== 'function',
    generation: state.generation,
    keyExtractable: nativeCredential(state).privateKey.extractable,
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
    scenarios[restoredScenario].policyId,
    scenarios[restoredScenario].resource,
  );
  if (
    restoredFacade.getSnapshot().consumerAuthorizations[0]?.authorizationId
    !== operationGeneration
  ) throw new Error('Operation did not re-read the active DPoP generation.');

  if (restoredScenario === 'workshop') {
    const loggedOut = await restoredFacade.logout();
    if (loggedOut.kind !== 'success') throw new Error('DPoP browser logout failed.');
    const cleared = await readActiveState();
    const afterLogout = await restoredFacade.fetchConsumer(
      scenarios.workshop.policyId,
      scenarios.workshop.resource,
    );
    const result = {
      operationGeneration,
      resourceStatus: resource.status,
      authorizationCountAfterCleanup:
        restoredFacade.getSnapshot().consumerAuthorizations.length,
      storedSchemaVersion: cleared.schemaVersion,
      fullSessionAuthenticated: restoredFacade.getSnapshot().session !== undefined,
      resourceStatusAfterLogout: afterLogout.status,
      credentialCleared: cleared.credential === null,
    };
    restoredFacade.stop();
    restoredFacade = undefined;
    return result;
  }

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
    authorizationCountAfterCleanup:
      restoredFacade.getSnapshot().consumerAuthorizations.length,
    storedSchemaVersion: repaired.schemaVersion,
    fullSessionAuthenticated: restoredFacade.getSnapshot().session !== undefined,
  };
  restoredFacade.stop();
  restoredFacade = undefined;
  return result;
}

window.startDpopBrowserRestoreAcceptance = startDpopBrowserRestoreAcceptance;
window.finishDpopBrowserRestoreAcceptance = finishDpopBrowserRestoreAcceptance;

const embeddedConsumer = new URL(location.href).searchParams.get('consumer');
if (embeddedConsumer === 'wiki' || embeddedConsumer === 'workshop') {
  // This small DOM harness exercises the production facade and default browser
  // ports. Product account dialog presentation is covered by its React tests.
  const scenario = scenarios[embeddedConsumer];
  const auth = createBrowserAuthFacade({ surface: scenario.surface });
  const login = document.querySelector<HTMLButtonElement>('#login')!;
  const consent = document.querySelector<HTMLInputElement>('#consent')!;
  const continuation = document.querySelector<HTMLButtonElement>('#continue')!;
  const cancel = document.querySelector<HTMLButtonElement>('#cancel')!;
  const logout = document.querySelector<HTMLButtonElement>('#logout')!;
  const status = document.querySelector<HTMLOutputElement>('#status')!;
  const resource = document.querySelector<HTMLButtonElement>('#resource')!;
  const resourceResult = document.querySelector<HTMLParagraphElement>('#resource-result')!;
  let loginResult: BrowserAuthLoginResult | undefined;

  function render() {
    const snapshot = auth.getSnapshot();
    const pending = isBrowserAuthLoginPending(snapshot.flow);
    const connected = snapshot.consumerAuthorizations.some((authorization) => (
      authorization.consumerPolicyId === scenario.policyId
    ));
    consent.disabled = pending;
    login.disabled = !consent.checked || pending;
    login.hidden = connected;
    logout.hidden = !connected;
    cancel.hidden = !pending;
    continuation.hidden = !snapshot.flow.continuation;
    continuation.textContent = snapshot.flow.continuation === 'authorize'
      ? 'Continue Discord sign-in'
      : 'Authorization complete; continue';
    status.textContent = connected
      ? 'Connected: Discord'
      : snapshot.flow.noticeKey ? getAuthMessage(snapshot.flow.noticeKey) : 'Not signed in';
  }

  consent.addEventListener('change', render);
  login.addEventListener('click', () => {
    if (!consent.checked) return;
    consent.checked = false;
    auth.startLogin('settings', {
      returnTo: location.pathname,
      consumerPolicyId: scenario.policyId,
    });
    render();
  });
  continuation.addEventListener('click', () => auth.continueLogin());
  cancel.addEventListener('click', () => auth.cancelLogin());
  logout.addEventListener('click', () => {
    void auth.logout().then((result) => {
      render();
      if (result.kind === 'failure') status.textContent = getAuthMessage(result.presentation.messageKey);
    });
  });
  resource.addEventListener('click', () => {
    void auth.fetchConsumer(scenario.policyId, scenario.resource).then((response) => {
      resourceResult.textContent = `Resource response: ${response.status}`;
    });
  });
  auth.subscribe(render);
  auth.subscribeLoginResults((result) => { loginResult = result; });
  auth.start();
  void auth.loadSession();
  render();
  window.readEmbeddedDpopEvidence = async () => {
    const state = await readActiveState();
    const snapshot = auth.getSnapshot();
    const persistedValues = [...storageValues(localStorage), ...storageValues(sessionStorage)];
    const seed = state.credential && 'privateKeySeed' in state.credential ? state.credential.privateKeySeed : null;
    const seedBase64 = seed && btoa(String.fromCharCode(...seed)).replace(/=+$/u, '');
    const seedEncodings = seed && seedBase64
      ? [seedBase64, seedBase64.replace(/\+/gu, '-').replace(/\//gu, '_'), seed.join(',')]
      : [];
    return {
      embedded: window.self !== window.top,
      broadcastChannelUnavailable: typeof BroadcastChannel !== 'function',
      fullSessionAuthenticated: snapshot.session !== undefined,
      authorizationCount: snapshot.consumerAuthorizations.length,
      loginResult,
      generation: state.generation,
      credentialPresent: state.credential !== null,
      keyExtractable: state.credential && 'privateKey' in state.credential
        ? state.credential.privateKey.extractable : null,
      persistedValues,
      secureContext: isSecureContext,
      nativeSubtle: hasNativeSubtleCrypto(),
      storedSchemaVersion: state.schemaVersion,
      keyKind: state.credential === null ? null : 'privateKey' in state.credential ? 'native' : 'fallback',
      fallbackSeedInWebStorageOrUrl: [...persistedValues, location.href].some((value) => (
        seedEncodings.some((encoding) => value.includes(encoding))
      )),
    };
  };
}
