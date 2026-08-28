import type { ModalSurfaceRouteAdapter } from '@/modules/catalog/modal/contracts';
import { postEmbedClose } from '@daoyuan/catalog/embed/ui/modal-bridge';
import { resolveEmbedModalRoute } from '@/modules/catalog/modal/embed/routes';

export type ModalSurfaceName = 'default' | 'embed';

export type ModalSurfacePolicy = {
  showWikiLink: boolean;
  supportsSequentialCharacterNavigation: boolean;
  prefetchAdjacentCharacterSequenceTargets: boolean;
};

export type ModalSurfaceDefinition = {
  name: ModalSurfaceName;
  routeAdapter?: ModalSurfaceRouteAdapter;
  policy: ModalSurfacePolicy;
};

const DEFAULT_MODAL_SURFACE: ModalSurfaceDefinition = {
  name: 'default',
  policy: {
    showWikiLink: false,
    supportsSequentialCharacterNavigation: true,
    prefetchAdjacentCharacterSequenceTargets: true,
  },
};

export const EMBED_MODAL_ROUTE_ADAPTER: ModalSurfaceRouteAdapter = {
  resolveRoute: resolveEmbedModalRoute,
  onClose: postEmbedClose,
};

const EMBED_MODAL_SURFACE: ModalSurfaceDefinition = {
  name: 'embed',
  routeAdapter: EMBED_MODAL_ROUTE_ADAPTER,
  policy: {
    showWikiLink: true,
    supportsSequentialCharacterNavigation: false,
    prefetchAdjacentCharacterSequenceTargets: false,
  },
};

const MODAL_SURFACES: Record<ModalSurfaceName, ModalSurfaceDefinition> = {
  default: DEFAULT_MODAL_SURFACE,
  embed: EMBED_MODAL_SURFACE,
};

export function resolveModalSurface(surface: ModalSurfaceName): ModalSurfaceDefinition {
  return MODAL_SURFACES[surface];
}
