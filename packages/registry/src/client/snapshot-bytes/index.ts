/**
 * The verified-bytes acceptor alone, for the preview Worker. Its closure must
 * stay Effect-free (see `module-boundaries.ts`): the Worker loads nothing it
 * does not run.
 */
export { acceptWorkshopRegistrySnapshotBytesValue } from '@daoyuan/registry/client';
