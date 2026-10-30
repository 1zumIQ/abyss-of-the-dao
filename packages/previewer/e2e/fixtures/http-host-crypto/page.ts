import {
  decodeWorkshopPreviewWorkerResponse,
  encodeWorkshopPreviewWorkerRequest,
  type WorkshopPreviewWorkerRequest,
  type WorkshopPreviewWorkerResponse,
} from '@daoyuan/previewer/worker/protocol';

export type HttpHostCryptoInput = Readonly<{
  descriptorBase64: string;
  indexBase64: string;
  snapshots: readonly Readonly<{ snapshotId: string; snapshotBase64: string }>[];
}>;

export type HttpHostCryptoResult = Readonly<{
  frameSecureContext: boolean;
  workerContext: Readonly<{ secureContext: boolean; nativeSubtle: boolean }>;
  responses: Readonly<Record<string, WorkshopPreviewWorkerResponse>>;
}>;

declare global {
  interface Window {
    runHttpHostCrypto(input: HttpHostCryptoInput): Promise<HttpHostCryptoResult>;
  }
}

const decodeBase64 = (value: string) => Uint8Array.from(atob(value), (character) => character.charCodeAt(0));

window.runHttpHostCrypto = async (input) => {
  const worker = new Worker('/worker.js');
  try {
    const workerContext = await new Promise<HttpHostCryptoResult['workerContext']>((resolve, reject) => {
      worker.addEventListener('error', (event) => reject(new Error(event.message)), { once: true });
      worker.addEventListener('message', (event: MessageEvent<{
        workerContext: HttpHostCryptoResult['workerContext'];
      }>) => resolve(event.data.workerContext), { once: true });
    });
    let revision = 0;
    const send = (payload: object) => new Promise<WorkshopPreviewWorkerResponse>((resolve) => {
      revision += 1;
      const onMessage = (event: MessageEvent<unknown>) => {
        const response = decodeWorkshopPreviewWorkerResponse(event.data);
        if (response.kind === 'progress') return;
        worker.removeEventListener('message', onMessage);
        resolve(response);
      };
      worker.addEventListener('message', onMessage);
      worker.postMessage(encodeWorkshopPreviewWorkerRequest({
        ...payload,
        sessionRevision: revision,
        actionId: `action_${revision}`,
      } as WorkshopPreviewWorkerRequest));
    });
    const responses: Record<string, WorkshopPreviewWorkerResponse> = {
      bootstrap: await send({
        kind: 'bootstrap-registry',
        descriptorBytes: decodeBase64(input.descriptorBase64),
        indexBytes: decodeBase64(input.indexBase64),
      }),
    };
    for (const { snapshotId, snapshotBase64 } of input.snapshots) {
      responses[snapshotId] = await send({
        kind: 'import-tavern-snapshot',
        snapshotId,
        snapshotBytes: decodeBase64(snapshotBase64),
      });
    }
    return { frameSecureContext: isSecureContext, workerContext, responses };
  } finally {
    worker.terminate();
  }
};
