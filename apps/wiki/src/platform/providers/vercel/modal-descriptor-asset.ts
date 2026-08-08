import 'server-only';

import type { ModalRouteDescriptorHint } from '@/modules/catalog/client-data/domain';

export async function readTrustedModalRouteDescriptor(
  _params: Readonly<{ version: string; name: string }>,
): Promise<ModalRouteDescriptorHint | null> {
  return null;
}
