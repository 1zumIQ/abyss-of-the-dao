import 'server-only';

import { createIngressAdmission } from '@daoyuan/http/ingress-rate-limit';
import { logWikiServerFailure } from '@daoyuan/wiki-observability/server';

/** The metered entry points, as their failure records name them. */
type MeteredIngress = 'applause_read' | 'applause_write' | 'share_create' | 'share_image';

export const admitIngress = createIngressAdmission<MeteredIngress>((facts, error) => (
  logWikiServerFailure({ event: 'wiki_ingress_unavailable', ...facts }, error)
));
