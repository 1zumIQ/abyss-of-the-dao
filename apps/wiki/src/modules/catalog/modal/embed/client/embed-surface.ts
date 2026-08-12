import type { ModalSurfaceRouteAdapter } from '@/modules/catalog/modal/contracts';
import { resolveEmbedModalRoute } from '@/modules/catalog/modal/embed/routes';
import { postEmbedClose } from './EmbedModalBridge';

export const EMBED_MODAL_ROUTE_ADAPTER: ModalSurfaceRouteAdapter = {
  resolveRoute: resolveEmbedModalRoute,
  onClose: postEmbedClose,
};
