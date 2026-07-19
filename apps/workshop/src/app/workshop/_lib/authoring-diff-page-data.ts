import 'server-only';

import {
  projectWorkshopAuthoringDraftDiffTransport,
  workshopAuthoringDraftDiffTransportSchemaV1,
  type WorkshopAuthoringDraftDiffReadModelV1,
} from '@/modules/authoring/domain';
import { parseWorkshopBrowserJsonForRsc } from '@/platform/browser-json';

/** Projects away trusted full bodies before applying the serialized RSC budget. */
export function projectWorkshopAuthoringDraftDiffForRsc(
  readModel: WorkshopAuthoringDraftDiffReadModelV1,
) {
  const transport = projectWorkshopAuthoringDraftDiffTransport(readModel);
  return parseWorkshopBrowserJsonForRsc(
    workshopAuthoringDraftDiffTransportSchemaV1,
    transport,
  );
}
