import type { ModalSurfaceRouteAdapter } from '@/modules/catalog/modal/contracts';
import { resolveEmbedModalPath } from '@/modules/catalog/modal/embed/routes';
import { postEmbedClose } from './EmbedModalBridge';

export const EMBED_MODAL_ROUTE_ADAPTER: ModalSurfaceRouteAdapter = {
  resolveHref: resolveEmbedModalPath,
  onClose: postEmbedClose,
};
