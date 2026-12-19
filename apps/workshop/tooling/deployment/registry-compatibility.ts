import type { WorkshopRegistrySnapshotHandle } from '@daoyuan/registry/client';

/** A changed pointer must go through full signature, integrity and graph verification again. */
export async function proveCurrentRegistry(input: {
  readHead(): Promise<Response>;
  verify(response: Response): Promise<Pick<WorkshopRegistrySnapshotHandle, 'identity' | 'copyDescriptorBytes'>>;
  verifyEmpty(): Promise<void>;
}) {
  let head = await input.readHead();
  if (head.status === 404) {
    await input.verifyEmpty();
    head = await input.readHead();
    if (head.status === 404) return 'empty';
  }
  for (;;) {
    if (!head.ok) throw new Error('Registry head read failed: ' + head.status);
    const snapshot = await input.verify(head);
    head = await input.readHead();
    if (!head.ok) throw new Error('Registry head recheck failed: ' + head.status);
    const fresh = await head.arrayBuffer();
    if (Buffer.from(snapshot.copyDescriptorBytes()).equals(new Uint8Array(fresh))) return snapshot.identity;
    head = new Response(fresh, { headers: head.headers });
  }
}
