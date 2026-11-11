import type { ModalSurfaceRouteAdapter } from '@/features/modal/navigation/route-types';
import { postEmbedClose } from '@daoyuan/modal/embed/ui/modal-bridge';
import { resolveEmbedModalRoute } from '@/features/modal/embed/embed-modal-routes';

export type ModalSurfaceName = 'default' | 'embed';

type ModalSurfacePolicy = {
  showWikiLink: boolean;
  /** An embed leaves its host page alone: links to Wiki and Workshop pages open in a new tab. */
  opensPageLinksInNewTab: boolean;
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
    opensPageLinksInNewTab: false,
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
    opensPageLinksInNewTab: true,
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
